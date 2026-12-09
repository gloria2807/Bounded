// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {AgentPolicyRegistry} from "./AgentPolicyRegistry.sol";
import {IProtectedVault, ICreditPool} from "./interfaces/IBounded.sol";

/// @title CreditPool
/// @notice Test-dollar lending pool for approved protected vaults. The credit limit is derived from
///         the vault's PROTECTED value (stock covered by a valid funded put x strike), never from a
///         market price, then multiplied by the maximum LTV and an optional extra haircut.
///         Loans must mature at least `maturityBuffer` before the protection expires.
///         There is no price-based liquidation. If a loan is unpaid at maturity it can be marked as
///         defaulted and the lender can force the vault to exercise its put to recover.
///         Repayment priority everywhere: (1) accrued interest, (2) principal, (3) remainder to treasury.
contract CreditPool is ICreditPool, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    uint256 public constant YEAR = 365 days;
    uint256 public constant MAX_LTV_BPS_CAP = 8_000; // governance cannot set LTV above 80%
    uint256 public constant MAX_APR_BPS_CAP = 5_000;

    IERC20 public immutable usd;
    AgentPolicyRegistry public immutable registry;

    struct RiskParams {
        uint16 maxLtvBps; // 7000 = 70%
        uint16 haircutBps; // extra safety haircut applied on top of LTV
        uint16 aprBps; // simple interest
        uint32 maturityBuffer; // seconds between loan maturity and put expiry
        uint32 maxLoanDuration; // seconds
    }

    enum LoanStatus {
        None,
        Active,
        Repaid,
        Defaulted,
        Recovered
    }

    struct Loan {
        uint256 principal;
        uint256 interest; // accrued, unpaid
        uint64 maturity;
        uint64 lastAccrual;
        LoanStatus status;
        uint256 totalBorrowed;
        uint256 totalRepaid;
    }

    RiskParams public params;
    mapping(address => bool) public approvedVault;
    mapping(address => Loan) internal _loans;
    mapping(address => uint256) public deposits;
    uint256 public totalDeposits;
    uint256 public totalPrincipalOutstanding;
    uint256 public interestEarned;

    event VaultApproval(address indexed vault, bool approved);
    event RiskParamsSet(RiskParams params);
    event LiquidityDeposited(address indexed lender, uint256 amount);
    event LiquidityWithdrawn(address indexed lender, uint256 amount);
    event LoanDrawn(address indexed vault, uint256 amount, uint64 maturity, uint256 protectedValue, uint256 creditLimit);
    event LoanRepaid(address indexed vault, address indexed payer, uint256 interestPaid, uint256 principalPaid, uint256 remainingDebt);
    event LoanDefaulted(address indexed vault, uint256 debt, uint64 maturity);
    event LoanRecovered(address indexed vault, uint256 proceeds, uint256 remainingDebt);

    error ZeroAmount();
    error InvalidParams();
    error VaultNotApproved(address vault);
    error BorrowingIsPaused();
    error NoValidProtection();
    error ProtectionExpired();
    error LoanOutlivesProtection(uint64 maturity, uint64 protectionExpiry, uint32 requiredBuffer);
    error MaturityInPast(uint64 maturity);
    error MaturityTooFar(uint64 maturity, uint256 latest);
    error MaturityMismatch(uint64 requested, uint64 existing);
    error ExceedsCreditLimit(uint256 requested, uint256 available, uint256 creditLimit);
    error InsufficientLiquidity(uint256 requested, uint256 available);
    error LoanInDefault();
    error NotDefaulted();
    error NotMatured(uint64 maturity);
    error NoDebt();
    error WithdrawExceedsDeposit(uint256 requested, uint256 deposited);

    constructor(address owner_, IERC20 usd_, AgentPolicyRegistry registry_, RiskParams memory params_) Ownable(owner_) {
        usd = usd_;
        registry = registry_;
        _setParams(params_);
    }

    // -------------------------------------------------------------- governance
    function setRiskParams(RiskParams calldata params_) external onlyOwner {
        _setParams(params_);
    }

    function _setParams(RiskParams memory p) internal {
        if (p.maxLtvBps == 0 || p.maxLtvBps > MAX_LTV_BPS_CAP) revert InvalidParams();
        if (p.haircutBps >= BPS || p.aprBps > MAX_APR_BPS_CAP) revert InvalidParams();
        if (p.maxLoanDuration == 0) revert InvalidParams();
        params = p;
        emit RiskParamsSet(p);
    }

    function setVaultApproval(address vault, bool approved) external onlyOwner {
        approvedVault[vault] = approved;
        emit VaultApproval(vault, approved);
    }

    function withdrawInterestIncome(address to, uint256 amount) external onlyOwner {
        if (amount > interestEarned) revert WithdrawExceedsDeposit(amount, interestEarned);
        interestEarned -= amount;
        usd.safeTransfer(to, amount);
    }

    // --------------------------------------------------------------- liquidity
    function deposit(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        deposits[msg.sender] += amount;
        totalDeposits += amount;
        usd.safeTransferFrom(msg.sender, address(this), amount);
        emit LiquidityDeposited(msg.sender, amount);
    }

    function withdraw(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (amount > deposits[msg.sender]) revert WithdrawExceedsDeposit(amount, deposits[msg.sender]);
        uint256 liquid = availableLiquidity();
        if (amount > liquid) revert InsufficientLiquidity(amount, liquid);
        deposits[msg.sender] -= amount;
        totalDeposits -= amount;
        usd.safeTransfer(msg.sender, amount);
        emit LiquidityWithdrawn(msg.sender, amount);
    }

    /// @notice Dollars available to lend: pool balance minus lender-owned interest income.
    function availableLiquidity() public view returns (uint256) {
        uint256 bal = usd.balanceOf(address(this));
        return bal > interestEarned ? bal - interestEarned : 0;
    }

    // ------------------------------------------------------------------- views
    function pendingInterest(address vault) public view returns (uint256) {
        Loan storage l = _loans[vault];
        if (l.principal == 0) return 0;
        uint256 dt = block.timestamp - l.lastAccrual;
        return Math.mulDiv(l.principal, uint256(params.aprBps) * dt, BPS * YEAR);
    }

    function debtOf(address vault) public view returns (uint256) {
        Loan storage l = _loans[vault];
        return l.principal + l.interest + pendingInterest(vault);
    }

    /// @notice protectedValue x maxLTV x (1 - haircut). Read directly from the vault.
    function creditLimit(address vault) public view returns (uint256) {
        uint256 pv = IProtectedVault(vault).protectedValue();
        uint256 afterLtv = Math.mulDiv(pv, params.maxLtvBps, BPS);
        return Math.mulDiv(afterLtv, BPS - params.haircutBps, BPS);
    }

    function availableCredit(address vault) public view returns (uint256) {
        if (!approvedVault[vault] || registry.borrowingPaused()) return 0;
        uint256 limit = creditLimit(vault);
        uint256 debt = debtOf(vault);
        uint256 headroom = limit > debt ? limit - debt : 0;
        return Math.min(headroom, availableLiquidity());
    }

    function getLoan(address vault) external view returns (Loan memory loan) {
        loan = _loans[vault];
        loan.interest += pendingInterest(vault);
    }

    // ------------------------------------------------------------------- borrow
    function borrow(uint256 amount, uint64 maturity) external nonReentrant {
        address vault = msg.sender;
        if (!approvedVault[vault]) revert VaultNotApproved(vault);
        if (registry.borrowingPaused()) revert BorrowingIsPaused();
        if (amount == 0) revert ZeroAmount();

        Loan storage l = _loans[vault];
        if (l.status == LoanStatus.Defaulted) revert LoanInDefault();
        _accrue(vault);

        uint256 pv = IProtectedVault(vault).protectedValue();
        if (pv == 0) revert NoValidProtection();
        uint64 expiry = IProtectedVault(vault).protectionExpiry();
        if (expiry <= block.timestamp) revert ProtectionExpired();

        if (l.status == LoanStatus.Active && l.principal > 0) {
            if (maturity != l.maturity) revert MaturityMismatch(maturity, l.maturity);
        } else {
            if (maturity <= block.timestamp) revert MaturityInPast(maturity);
            uint256 latest = block.timestamp + params.maxLoanDuration;
            if (maturity > latest) revert MaturityTooFar(maturity, latest);
        }
        if (uint256(maturity) + params.maturityBuffer > expiry) {
            revert LoanOutlivesProtection(maturity, expiry, params.maturityBuffer);
        }

        uint256 limit = creditLimit(vault);
        uint256 debt = l.principal + l.interest;
        uint256 headroom = limit > debt ? limit - debt : 0;
        if (amount > headroom) revert ExceedsCreditLimit(amount, headroom, limit);
        uint256 liquid = availableLiquidity();
        if (amount > liquid) revert InsufficientLiquidity(amount, liquid);

        l.principal += amount;
        l.totalBorrowed += amount;
        l.maturity = maturity;
        l.status = LoanStatus.Active;
        totalPrincipalOutstanding += amount;

        usd.safeTransfer(vault, amount);
        emit LoanDrawn(vault, amount, maturity, pv, limit);
    }

    // -------------------------------------------------------------------- repay
    /// @notice Anyone may repay on a vault's behalf (the vault itself, RevenueSplitter, the operator).
    ///         Applies to interest first, then principal. Pulls only what is owed.
    function repay(address vault, uint256 amount) external nonReentrant returns (uint256 applied) {
        if (amount == 0) revert ZeroAmount();
        _accrue(vault);
        Loan storage l = _loans[vault];
        uint256 debt = l.principal + l.interest;
        if (debt == 0) revert NoDebt();
        applied = Math.min(amount, debt);

        uint256 interestPaid = Math.min(applied, l.interest);
        uint256 principalPaid = applied - interestPaid;
        l.interest -= interestPaid;
        l.principal -= principalPaid;
        l.totalRepaid += applied;
        totalPrincipalOutstanding -= principalPaid;
        interestEarned += interestPaid;

        if (l.principal == 0 && l.interest == 0) {
            l.status = l.status == LoanStatus.Defaulted ? LoanStatus.Recovered : LoanStatus.Repaid;
        }
        usd.safeTransferFrom(msg.sender, address(this), applied);
        emit LoanRepaid(vault, msg.sender, interestPaid, principalPaid, l.principal + l.interest);
    }

    // ---------------------------------------------------------------- default
    function markDefault(address vault) external {
        Loan storage l = _loans[vault];
        if (l.status != LoanStatus.Active) revert NoDebt();
        if (block.timestamp <= l.maturity) revert NotMatured(l.maturity);
        _accrue(vault);
        if (l.principal + l.interest == 0) revert NoDebt();
        l.status = LoanStatus.Defaulted;
        emit LoanDefaulted(vault, l.principal + l.interest, l.maturity);
    }

    /// @notice Lender-side recovery: force the defaulted vault to exercise its put. The vault routes
    ///         proceeds through repay() (interest, then principal) and sends any surplus to treasury.
    function recover(address vault) external onlyOwner returns (uint256 proceeds) {
        if (_loans[vault].status != LoanStatus.Defaulted) revert NotDefaulted();
        proceeds = IProtectedVault(vault).recoverForPool();
        emit LoanRecovered(vault, proceeds, debtOf(vault));
    }

    function _accrue(address vault) internal {
        Loan storage l = _loans[vault];
        uint256 pending = pendingInterest(vault);
        if (pending > 0) l.interest += pending;
        l.lastAccrual = uint64(block.timestamp);
    }
}
