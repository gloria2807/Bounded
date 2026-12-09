// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AgentPolicyRegistry} from "./AgentPolicyRegistry.sol";
import {MockStockMarket} from "./MockStockMarket.sol";

/// @title TreasuryVault
/// @notice Holds the agent's investable treasury: test dollars and NVDA-DEMO. The agent can buy the
///         approved stock through the approved market and move stock or premium budget into the
///         ProtectedCreditVault. Nothing else leaves without governance.
contract TreasuryVault is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable usd;
    IERC20 public immutable stock;
    AgentPolicyRegistry public immutable registry;
    MockStockMarket public immutable market;
    /// @notice The only address treasury assets can be moved to by the agent. Set once.
    address public creditVault;
    /// @notice The RevenueSplitter. Only its inflows count as research revenue. Set once.
    address public revenueSource;

    uint256 public constant BPS = 10_000;
    /// @notice Share of every revenue inflow earmarked for stock purchases (set by governance, the user).
    uint16 public investBps;
    /// @notice Revenue earmarked for stock that has not been invested yet (USD base units).
    uint256 public revenueToInvest;
    uint256 public totalRevenueReceived;
    uint256 public totalRevenueInvested;

    struct Acquisition {
        uint256 stockAmount;
        uint256 cost;
        uint256 price;
        uint256 marketPurchaseId;
        uint64 timestamp;
        bool fromRevenue;
    }

    Acquisition[] internal _acquisitions;
    uint256 public totalUsdReceived;
    uint256 public totalStockAcquired;
    uint256 public totalCostBasis;

    event TreasuryFunded(address indexed from, uint256 amount, string source);
    event StockAcquired(uint256 indexed acquisitionId, uint256 stockAmount, uint256 cost, uint256 price);
    event StockMovedToCreditVault(uint256 amount);
    event UsdMovedToCreditVault(uint256 amount);
    event CreditVaultSet(address creditVault);
    event GovernanceWithdrawal(address indexed token, address indexed to, uint256 amount);
    event RevenueSourceSet(address revenueSource);
    event InvestShareSet(uint16 investBps);
    event RevenueEarmarked(uint256 revenue, uint256 earmarked, uint256 revenueToInvest);
    event RevenueInvested(uint256 indexed acquisitionId, uint256 cost, uint256 stockAmount, uint256 revenueToInvestLeft);

    error ZeroAmount();
    error CreditVaultAlreadySet();
    error CreditVaultNotSet();
    error InsufficientTreasuryFunds(uint256 requested, uint256 available);
    error RevenueSourceAlreadySet();
    error InvalidShare(uint16 bps);
    error NothingToInvest();

    constructor(address owner_, IERC20 usd_, IERC20 stock_, AgentPolicyRegistry registry_, MockStockMarket market_)
        Ownable(owner_)
    {
        usd = usd_;
        stock = stock_;
        registry = registry_;
        market = market_;
    }

    function setCreditVault(address creditVault_) external onlyOwner {
        if (creditVault != address(0)) revert CreditVaultAlreadySet();
        creditVault = creditVault_;
        emit CreditVaultSet(creditVault_);
    }

    function setRevenueSource(address source) external onlyOwner {
        if (revenueSource != address(0)) revert RevenueSourceAlreadySet();
        revenueSource = source;
        emit RevenueSourceSet(source);
    }

    /// @notice Governance (the user) sets the share of revenue that goes into stock. 0-100%.
    function setInvestBps(uint16 bps) external onlyOwner {
        if (bps > BPS) revert InvalidShare(bps);
        investBps = bps;
        emit InvestShareSet(bps);
    }

    /// @notice Record an inflow (revenue allocation, exercise surplus or operator seed capital).
    ///         Only inflows from the RevenueSplitter are revenue; investBps of them is earmarked for stock.
    function fund(uint256 amount, string calldata source) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        totalUsdReceived += amount;
        usd.safeTransferFrom(msg.sender, address(this), amount);
        emit TreasuryFunded(msg.sender, amount, source);
        if (msg.sender == revenueSource && revenueSource != address(0)) {
            uint256 earmark = (amount * investBps) / BPS;
            totalRevenueReceived += amount;
            revenueToInvest += earmark;
            emit RevenueEarmarked(amount, earmark, revenueToInvest);
        }
    }

    /// @notice Agent invests the earmarked revenue in the approved stock. It can only spend what
    ///         customers actually paid in (times the user-set share); the cost never exceeds it.
    function investRevenue() external nonReentrant returns (uint256 acquisitionId, uint256 stockAmount, uint256 cost) {
        registry.requirePermission(msg.sender, registry.PERM_BUY_STOCK());
        uint256 budget = revenueToInvest;
        uint256 px = market.price();
        stockAmount = (budget * 1e18) / px; // floor: never spend more than the budget
        if (stockAmount == 0) revert NothingToInvest();
        if (market.quote(stockAmount) > budget) stockAmount -= 1;
        acquisitionId = _buy(stockAmount, budget, true);
        cost = _acquisitions[acquisitionId].cost;
        revenueToInvest = budget - cost;
        totalRevenueInvested += cost;
        emit RevenueInvested(acquisitionId, cost, stockAmount, revenueToInvest);
    }

    /// @notice Agent buys approved stock with treasury dollars, within its per-trade limit.
    function buyStock(uint256 stockAmount, uint256 maxCost) external nonReentrant returns (uint256 acquisitionId) {
        registry.requirePermission(msg.sender, registry.PERM_BUY_STOCK());
        acquisitionId = _buy(stockAmount, maxCost, false);
    }

    function _buy(uint256 stockAmount, uint256 maxCost, bool fromRevenue) internal returns (uint256 acquisitionId) {
        if (stockAmount == 0) revert ZeroAmount();
        uint256 cost = market.quote(stockAmount);
        registry.requireWithinLimit(cost, registry.limits().maxStockPurchase);
        uint256 available = usd.balanceOf(address(this));
        if (cost > available) revert InsufficientTreasuryFunds(cost, available);

        usd.forceApprove(address(market), cost);
        (uint256 purchaseId, uint256 paid) = market.buy(stockAmount, maxCost);
        usd.forceApprove(address(market), 0);

        uint256 px = market.price();
        acquisitionId = _acquisitions.length;
        _acquisitions.push(Acquisition(stockAmount, paid, px, purchaseId, uint64(block.timestamp), fromRevenue));
        totalStockAcquired += stockAmount;
        totalCostBasis += paid;
        emit StockAcquired(acquisitionId, stockAmount, paid, px);
    }

    /// @notice Agent moves stock into the protected credit vault (the only permitted destination).
    function moveStockToCreditVault(uint256 amount) external nonReentrant {
        registry.requirePermission(msg.sender, registry.PERM_MOVE_TREASURY());
        if (creditVault == address(0)) revert CreditVaultNotSet();
        if (amount == 0) revert ZeroAmount();
        stock.safeTransfer(creditVault, amount);
        emit StockMovedToCreditVault(amount);
    }

    /// @notice Agent moves a capped amount of dollars (e.g. the put premium budget) to the credit vault.
    function moveUsdToCreditVault(uint256 amount) external nonReentrant {
        registry.requirePermission(msg.sender, registry.PERM_MOVE_TREASURY());
        if (creditVault == address(0)) revert CreditVaultNotSet();
        if (amount == 0) revert ZeroAmount();
        registry.requireWithinLimit(amount, registry.limits().maxTreasuryTransfer);
        usd.safeTransfer(creditVault, amount);
        emit UsdMovedToCreditVault(amount);
    }

    /// @notice Governance-only withdrawal (used by the demo reset to recycle test funds).
    function governanceWithdraw(IERC20 token, address to, uint256 amount) external onlyOwner {
        token.safeTransfer(to, amount);
        emit GovernanceWithdrawal(address(token), to, amount);
    }

    function usdBalance() external view returns (uint256) {
        return usd.balanceOf(address(this));
    }

    function stockBalance() external view returns (uint256) {
        return stock.balanceOf(address(this));
    }

    function acquisitionCount() external view returns (uint256) {
        return _acquisitions.length;
    }

    function acquisition(uint256 id) external view returns (Acquisition memory) {
        return _acquisitions[id];
    }
}
