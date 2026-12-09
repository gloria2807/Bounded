// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title MockStockToken (NVDA-DEMO)
/// @notice TESTNET-ONLY MOCK ASSET. This token is not NVIDIA stock, not a Coinbase-issued
///         tokenized stock, not a B20 token and not a security of any kind. It exists only so
///         the Bounded demo can execute real Base Sepolia transactions.
/// @dev Exposes the same read-only multiplier helpers as the Base B20 asset interface
///      (multiplier, uiMultiplier, balanceOfUI, toUIAmount, fromUIAmount) so the app can use
///      one multiplier-aware reader for both official B20 assets and this mock. The mock's
///      multiplier starts at 1.0 (WAD) and is owner-controlled to demonstrate a corporate action.
contract MockStockToken is ERC20, Ownable {
    uint256 public constant WAD_PRECISION = 1e18;

    string public constant DISCLAIMER =
        "Testnet mock asset for the Bounded demo. Not NVIDIA stock, not a Coinbase tokenized stock, not a security.";
    bool public constant IS_MOCK = true;

    uint256 public multiplier = WAD_PRECISION;

    event MultiplierUpdated(uint256 previous, uint256 current);

    error ZeroMultiplier();

    constructor(address owner_) ERC20("NVDA-DEMO Bounded Testnet Mock", "NVDA-DEMO") Ownable(owner_) {}

    /// @notice Administrator-controlled mint for the initial test environment.
    function mint(address to, uint256 amount) external onlyOwner {
        _mint(to, amount);
    }

    function setMultiplier(uint256 newMultiplier) external onlyOwner {
        if (newMultiplier == 0) revert ZeroMultiplier();
        emit MultiplierUpdated(multiplier, newMultiplier);
        multiplier = newMultiplier;
    }

    function uiMultiplier() external view returns (uint256) {
        return multiplier;
    }

    function balanceOfUI(address account) external view returns (uint256) {
        return (balanceOf(account) * multiplier) / WAD_PRECISION;
    }

    function toUIAmount(uint256 raw) external view returns (uint256) {
        return (raw * multiplier) / WAD_PRECISION;
    }

    function fromUIAmount(uint256 ui) external view returns (uint256) {
        return (ui * WAD_PRECISION) / multiplier;
    }
}
