// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {AgentPolicyRegistry} from "./AgentPolicyRegistry.sol";
import {CollateralisedPut} from "./CollateralisedPut.sol";
import {IProtectedVault, ICreditPool, ITreasuryFund, IOperatingReserveFund} from "./interfaces/IBounded.sol";

/// @title ProtectedCreditVault
/// @notice Holds protected stock plus the protective put, and is the borrower CreditPool recognises.
///         Its "protected value" counts ONLY stock covered by a valid, unexpired, fully collateralised
///         put held by this vault: protectedValue = min(stock held, put quantity) x strike.
///         Uncovered stock, expired puts and puts held by anyone else count for nothing.
contract ProtectedCreditVault is IProtectedVault, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable usd;
    IERC20 public immutable stock;
    AgentPolicyRegistry public immutable registry;
    CollateralisedPut public immutable putContract;
    ITreasuryFund public immutable treasury;
    ICreditPool public creditPool;
    /// @notice Where borrowed working capital may go: the OperatingReserve (expenses only). Set once.
    address public operatingReserve;

    uint256 public activePutId;
    uint256 public lastExercisedPutId;

    event CreditPoolSet(address creditPool);
    event ProtectionPurchased(uint256 indexed putId, uint256 quantity, uint256 strike, uint256 premium, uint64 expiry);
    event Borrowed(uint256 amount, uint64 maturity);
    event Repaid(uint256 requested, uint256 applied);
    event ExerciseSettled(uint256 indexed putId, uint256 proceeds, uint256 debtRepaid, uint256 surplusToTreasury, bool recovery);
    event StockWithdrawn(address indexed to, uint256 amount);
    event UsdWithdrawn(address indexed to, uint256 amount);
    event ProtectionReleased(uint256 indexed putId);
    event OperatingReserveSet(address operatingReserve);
    event WorkingCapitalDrawn(uint256 amount, uint256 debt);

    error CreditPoolAlreadySet();
    error OnlyCreditPool();
    error ZeroAddress();
    error ProtectionAlreadyActive(uint256 putId);
    error NoActiveProtection();
    error PutNotForThisVault(uint256 putId);
    error PutNotOffered(uint256 putId);
    error PutNotFullyCollateralised(uint256 putId, uint256 collateral, uint256 required);
    error UncoveredPut(uint256 quantity, uint256 stockHeld);
    error CollateralLockedByDebt(uint256 debt);
    error ZeroAmount();
    error OperatingReserveAlreadySet();
    error OperatingReserveNotSet();
    error InsufficientVaultCash(uint256 requested, uint256 available);

    constructor(
        address owner_,
        IERC20 usd_,
        IERC20 stock_,
        AgentPolicyRegistry registry_,
        CollateralisedPut putContract_,
        ITreasuryFund treasury_
    ) Ownable(owner_) {
        usd = usd_;
        stock = stock_;
        registry = registry_;
        putContract = putContract_;
        treasury = treasury_;
    }

    function setCreditPool(ICreditPool pool) external onlyOwner {
        if (address(creditPool) != address(0)) revert CreditPoolAlreadySet();
        if (address(pool) == address(0)) revert ZeroAddress();
        creditPool = pool;
        emit CreditPoolSet(address(pool));
    }

    function setOperatingReserve(address reserve) external onlyOwner {
        if (operatingReserve != address(0)) revert OperatingReserveAlreadySet();
        if (reserve == address(0)) revert ZeroAddress();
        operatingReserve = reserve;
        emit OperatingReserveSet(reserve);
    }

    /// @notice Agent sends borrowed dollars to the OperatingReserve to pay running costs (e.g. compute).
    ///         Only dollars can move this way, never the protected stock, and only up to the agent's
    ///         per-transaction treasury-transfer limit. The reserve can then only pay approved expenses.
    function fundOperatingReserve(uint256 amount) external nonReentrant {
        registry.requirePermission(msg.sender, registry.PERM_DRAW_WORKING_CAPITAL());
        if (operatingReserve == address(0)) revert OperatingReserveNotSet();
        if (amount == 0) revert ZeroAmount();
        registry.requireWithinLimit(amount, registry.limits().maxTreasuryTransfer);
        uint256 cash = usd.balanceOf(address(this));
        if (amount > cash) revert InsufficientVaultCash(amount, cash);
        usd.forceApprove(operatingReserve, amount);
        IOperatingReserveFund(operatingReserve).fund(amount);
        emit WorkingCapitalDrawn(amount, address(creditPool) == address(0) ? 0 : creditPool.debtOf(address(this)));
    }

    // ------------------------------------------------------------- protection
    /// @notice Buy an offered put that names this vault as buyer. The vault checks for itself that the
    ///         put is fully collateralised and that it actually holds the stock being protected.
    function buyProtection(uint256 putId) external nonReentrant {
        registry.requirePermission(msg.sender, registry.PERM_BUY_PUT());
        if (activePutId != 0 && putContract.isValidProtection(activePutId, address(this))) {
            revert ProtectionAlreadyActive(activePutId);
        }
        CollateralisedPut.Put memory p = putContract.getPut(putId);
        if (p.buyer != address(this)) revert PutNotForThisVault(putId);
        if (p.status != CollateralisedPut.Status.Offered) revert PutNotOffered(putId);
        uint256 required = putContract.requiredCollateral(p.quantity, p.strike);
        if (p.collateral < required) revert PutNotFullyCollateralised(putId, p.collateral, required);
        uint256 held = stock.balanceOf(address(this));
        if (held < p.quantity) revert UncoveredPut(p.quantity, held);
        registry.requireWithinLimit(p.premium, registry.limits().maxPutPremium);

        usd.forceApprove(address(putContract), p.premium);
        putContract.buyPut(putId);
        usd.forceApprove(address(putContract), 0);
        activePutId = putId;
        emit ProtectionPurchased(putId, p.quantity, p.strike, p.premium, p.expiry);
    }

    /// @inheritdoc IProtectedVault
    function protectedValue() public view returns (uint256) {
        uint256 id = activePutId;
        if (id == 0 || !putContract.isValidProtection(id, address(this))) return 0;
        CollateralisedPut.Put memory p = putContract.getPut(id);
        uint256 covered = Math.min(p.quantity, stock.balanceOf(address(this)));
        return Math.mulDiv(covered, p.strike, 1e18); // rounded down: never overstate protection
    }

    /// @inheritdoc IProtectedVault
    function protectionExpiry() public view returns (uint64) {
        uint256 id = activePutId;
        if (id == 0 || !putContract.isValidProtection(id, address(this))) return 0;
        return putContract.getPut(id).expiry;
    }

    // ------------------------------------------------------------------ credit
    function borrow(uint256 amount, uint64 maturity) external nonReentrant {
        registry.requirePermission(msg.sender, registry.PERM_BORROW());
        registry.requireWithinLimit(amount, registry.limits().maxBorrowPerDraw);
        creditPool.borrow(amount, maturity);
        emit Borrowed(amount, maturity);
    }

    function repay(uint256 amount) external nonReentrant returns (uint256 applied) {
        registry.requirePermission(msg.sender, registry.PERM_REPAY());
        usd.forceApprove(address(creditPool), amount);
        applied = creditPool.repay(address(this), amount);
        usd.forceApprove(address(creditPool), 0);
        emit Repaid(amount, applied);
    }

    // ---------------------------------------------------------------- exercise
    /// @notice Agent exercises the active put. Proceeds repay interest, then principal; the rest goes to treasury.
    function exercisePut() external nonReentrant returns (uint256 proceeds) {
        registry.requirePermission(msg.sender, registry.PERM_EXERCISE_PUT());
        proceeds = _exerciseAndSettle(false);
    }

    /// @notice Default recovery: the pool (lender) can force exercise after a loan defaults.
    function recoverForPool() external nonReentrant returns (uint256 proceeds) {
        if (msg.sender != address(creditPool)) revert OnlyCreditPool();
        proceeds = _exerciseAndSettle(true);
    }

    function _exerciseAndSettle(bool recovery) internal returns (uint256 proceeds) {
        uint256 id = activePutId;
        if (id == 0) revert NoActiveProtection();
        CollateralisedPut.Put memory p = putContract.getPut(id);

        stock.forceApprove(address(putContract), p.quantity);
        proceeds = putContract.exercise(id); // reverts if expired, already exercised or stock missing
        stock.forceApprove(address(putContract), 0);
        activePutId = 0;
        lastExercisedPutId = id;

        // Repayment priority: CreditPool.repay applies accrued interest first, then principal.
        uint256 debt = creditPool.debtOf(address(this));
        uint256 toRepay = Math.min(proceeds, debt);
        uint256 applied;
        if (toRepay > 0) {
            usd.forceApprove(address(creditPool), toRepay);
            applied = creditPool.repay(address(this), toRepay);
            usd.forceApprove(address(creditPool), 0);
        }
        uint256 surplus = proceeds - applied;
        if (surplus > 0) {
            usd.forceApprove(address(treasury), surplus);
            treasury.fund(surplus, "put exercise surplus");
        }
        emit ExerciseSettled(id, proceeds, applied, surplus, recovery);
    }

    // -------------------------------------------------------------- governance
    /// @notice Collateral can only leave when no debt remains.
    function withdrawStock(address to, uint256 amount) external onlyOwner nonReentrant {
        uint256 debt = address(creditPool) == address(0) ? 0 : creditPool.debtOf(address(this));
        if (debt > 0) revert CollateralLockedByDebt(debt);
        stock.safeTransfer(to, amount);
        emit StockWithdrawn(to, amount);
    }

    /// @notice Detach the current put from the vault (it stops counting as protection). Refused while
    ///         any debt remains, so the agent's loan can never lose its protection this way.
    function releaseProtection() external onlyOwner nonReentrant {
        uint256 debt = address(creditPool) == address(0) ? 0 : creditPool.debtOf(address(this));
        if (debt > 0) revert CollateralLockedByDebt(debt);
        uint256 id = activePutId;
        activePutId = 0;
        emit ProtectionReleased(id);
    }

    function withdrawUsd(address to, uint256 amount) external onlyOwner nonReentrant {
        uint256 debt = address(creditPool) == address(0) ? 0 : creditPool.debtOf(address(this));
        if (debt > 0) revert CollateralLockedByDebt(debt);
        usd.safeTransfer(to, amount);
        emit UsdWithdrawn(to, amount);
    }

    function stockBalance() external view returns (uint256) {
        return stock.balanceOf(address(this));
    }

    function usdBalance() external view returns (uint256) {
        return usd.balanceOf(address(this));
    }
}
