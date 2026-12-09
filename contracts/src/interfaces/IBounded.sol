// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice What CreditPool reads from a borrower vault. The pool never accepts these values from
///         the agent: it calls the vault, which derives them from the put contract and its balances.
interface IProtectedVault {
    function protectedValue() external view returns (uint256);
    function protectionExpiry() external view returns (uint64);
    function recoverForPool() external returns (uint256 proceeds);
}

interface ICreditPool {
    function borrow(uint256 amount, uint64 maturity) external;
    function repay(address vault, uint256 amount) external returns (uint256 applied);
    function debtOf(address vault) external view returns (uint256);
}

interface IOperatingReserveFund {
    function fund(uint256 amount) external;
}

interface ITreasuryFund {
    function fund(uint256 amount, string calldata source) external;
}
