// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {AgentPolicyRegistry} from "./AgentPolicyRegistry.sol";

/// @title OperatingReserve
/// @notice Money the agent is NOT allowed to invest. It can only pay approved operating expenses
///         (data, compute, gas top-ups...) to approved payees, each below a per-transaction cap.
/// @dev There is deliberately no approve(), no generic transfer and no way to post this balance as
///      collateral: CreditPool and ProtectedCreditVault never read it. Investment destinations
///      (treasury, market, option and credit contracts) are permanently blocked as payees.
contract OperatingReserve is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable usd;
    AgentPolicyRegistry public immutable registry;

    struct Category {
        bool approved;
        uint256 maxPerTx;
        string label;
    }

    struct Expense {
        bytes32 category;
        address payee;
        uint256 amount;
        string memo;
        uint64 timestamp;
    }

    mapping(bytes32 => Category) public categories;
    /// @notice payee => category it may be paid under.
    mapping(address => bytes32) public payeeCategory;
    /// @notice Addresses that can never receive reserve money (investment and collateral contracts).
    mapping(address => bool) public blockedDestination;

    Expense[] internal _expenses;
    uint256 public totalReceived;
    uint256 public totalSpent;

    event CategorySet(bytes32 indexed category, bool approved, uint256 maxPerTx, string label);
    event PayeeSet(address indexed payee, bytes32 indexed category);
    event DestinationBlocked(address indexed destination);
    event ReserveFunded(address indexed from, uint256 amount);
    event ExpensePaid(uint256 indexed expenseId, bytes32 indexed category, address indexed payee, uint256 amount, string memo);

    error ZeroAmount();
    error ZeroAddress();
    error InvestmentDestinationBlocked(address destination);
    error CategoryNotApproved(bytes32 category);
    error PayeeNotApproved(address payee, bytes32 category);
    error ExpenseAboveCategoryLimit(uint256 amount, uint256 maxPerTx);

    constructor(address owner_, IERC20 usd_, AgentPolicyRegistry registry_) Ownable(owner_) {
        usd = usd_;
        registry = registry_;
    }

    // -------------------------------------------------------------- governance
    function setCategory(bytes32 category, bool approved, uint256 maxPerTx, string calldata label) external onlyOwner {
        categories[category] = Category(approved, maxPerTx, label);
        emit CategorySet(category, approved, maxPerTx, label);
    }

    function setPayee(address payee, bytes32 category) external onlyOwner {
        if (payee == address(0)) revert ZeroAddress();
        if (blockedDestination[payee]) revert InvestmentDestinationBlocked(payee);
        payeeCategory[payee] = category;
        emit PayeeSet(payee, category);
    }

    /// @notice Permanently block a destination. There is no unblock function by design.
    function blockDestination(address destination) external onlyOwner {
        blockedDestination[destination] = true;
        payeeCategory[destination] = bytes32(0);
        emit DestinationBlocked(destination);
    }

    // ------------------------------------------------------------------ inflow
    /// @notice Pull-based funding (RevenueSplitter uses this so every inflow is recorded).
    function fund(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        totalReceived += amount;
        usd.safeTransferFrom(msg.sender, address(this), amount);
        emit ReserveFunded(msg.sender, amount);
    }

    // ----------------------------------------------------------------- outflow
    /// @notice Pay an approved operating expense. Agent-only, capped per transaction.
    function payExpense(bytes32 category, address payee, uint256 amount, string calldata memo)
        external
        nonReentrant
        returns (uint256 expenseId)
    {
        registry.requirePermission(msg.sender, registry.PERM_PAY_EXPENSE());
        if (amount == 0) revert ZeroAmount();
        if (blockedDestination[payee]) revert InvestmentDestinationBlocked(payee);
        Category memory c = categories[category];
        if (!c.approved) revert CategoryNotApproved(category);
        if (payeeCategory[payee] != category) revert PayeeNotApproved(payee, category);
        if (amount > c.maxPerTx) revert ExpenseAboveCategoryLimit(amount, c.maxPerTx);
        registry.requireWithinLimit(amount, registry.limits().maxExpense);

        expenseId = _expenses.length;
        _expenses.push(Expense(category, payee, amount, memo, uint64(block.timestamp)));
        totalSpent += amount;
        usd.safeTransfer(payee, amount);
        emit ExpensePaid(expenseId, category, payee, amount, memo);
    }

    function balance() external view returns (uint256) {
        return usd.balanceOf(address(this));
    }

    function expenseCount() external view returns (uint256) {
        return _expenses.length;
    }

    function expense(uint256 id) external view returns (Expense memory) {
        return _expenses[id];
    }
}
