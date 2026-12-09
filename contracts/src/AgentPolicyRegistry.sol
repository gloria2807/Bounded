// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";

/// @title AgentPolicyRegistry
/// @notice The single source of truth for what the Bounded agent is allowed to do.
/// @dev Every Bounded contract asks this registry before acting on the agent's behalf.
///      Only the owner (governance) can change permissions or limits. The owner is
///      expected to be a multisig or a TimelockController in production; Ownable2Step
///      makes that hand-over safe. The agent can pause new borrowing, but it can never
///      unpause, grant itself permissions or change limits.
contract AgentPolicyRegistry is Ownable2Step {
    // ---------------------------------------------------------------- permissions
    uint256 public constant PERM_REQUEST_RESEARCH = 1 << 0;
    uint256 public constant PERM_BUY_STOCK = 1 << 1;
    uint256 public constant PERM_BUY_PUT = 1 << 2;
    uint256 public constant PERM_BORROW = 1 << 3;
    uint256 public constant PERM_REPAY = 1 << 4;
    uint256 public constant PERM_PAY_EXPENSE = 1 << 5;
    uint256 public constant PERM_PAUSE_BORROWING = 1 << 6;
    uint256 public constant PERM_EXERCISE_PUT = 1 << 7;
    uint256 public constant PERM_MOVE_TREASURY = 1 << 8;
    uint256 public constant PERM_ALLOCATE_REVENUE = 1 << 9;
    uint256 public constant PERM_DRAW_WORKING_CAPITAL = 1 << 10;

    /// @notice Per-transaction spending limits for the agent, in USD base units (6 decimals).
    struct Limits {
        uint256 maxStockPurchase;
        uint256 maxPutPremium;
        uint256 maxBorrowPerDraw;
        uint256 maxExpense;
        uint256 maxTreasuryTransfer;
    }

    address public agent;
    uint256 public agentPermissions;
    Limits internal _limits;
    bool public borrowingPaused;

    error NotAgent(address caller);
    error MissingPermission(address caller, uint256 permission);
    error LimitExceeded(uint256 requested, uint256 limit);
    error ZeroAddress();
    error NotAuthorisedToPause(address caller);

    event AgentSet(address indexed previousAgent, address indexed newAgent);
    event PermissionsSet(address indexed agent, uint256 permissions);
    event LimitsSet(Limits limits);
    event BorrowingPaused(address indexed by, string reason);
    event BorrowingUnpaused(address indexed by);

    constructor(address owner_, address agent_, uint256 permissions_, Limits memory limits_) Ownable(owner_) {
        if (agent_ == address(0)) revert ZeroAddress();
        agent = agent_;
        agentPermissions = permissions_;
        _limits = limits_;
        emit AgentSet(address(0), agent_);
        emit PermissionsSet(agent_, permissions_);
        emit LimitsSet(limits_);
    }

    // ------------------------------------------------------------- governance only
    function setAgent(address newAgent) external onlyOwner {
        if (newAgent == address(0)) revert ZeroAddress();
        emit AgentSet(agent, newAgent);
        agent = newAgent;
    }

    function setPermissions(uint256 permissions) external onlyOwner {
        agentPermissions = permissions;
        emit PermissionsSet(agent, permissions);
    }

    function setLimits(Limits calldata limits_) external onlyOwner {
        _limits = limits_;
        emit LimitsSet(limits_);
    }

    function unpauseBorrowing() external onlyOwner {
        borrowingPaused = false;
        emit BorrowingUnpaused(msg.sender);
    }

    // ------------------------------------------------------- agent or governance
    /// @notice Stop all new borrowing. The agent may call this (risk-off), only governance may undo it.
    function pauseBorrowing(string calldata reason) external {
        if (msg.sender != owner()) {
            if (msg.sender != agent || agentPermissions & PERM_PAUSE_BORROWING == 0) {
                revert NotAuthorisedToPause(msg.sender);
            }
        }
        borrowingPaused = true;
        emit BorrowingPaused(msg.sender, reason);
    }

    // ------------------------------------------------------------------- checks
    function limits() external view returns (Limits memory) {
        return _limits;
    }

    function isAgent(address caller) public view returns (bool) {
        return caller == agent;
    }

    function hasPermission(address caller, uint256 permission) public view returns (bool) {
        return caller == agent && agentPermissions & permission == permission;
    }

    /// @notice Reverts unless `caller` is the agent holding `permission`.
    function requirePermission(address caller, uint256 permission) external view {
        if (caller != agent) revert NotAgent(caller);
        if (agentPermissions & permission != permission) revert MissingPermission(caller, permission);
    }

    /// @notice Reverts unless `amount` is within the configured per-transaction limit.
    function requireWithinLimit(uint256 amount, uint256 limit) public pure {
        if (amount > limit) revert LimitExceeded(amount, limit);
    }
}
