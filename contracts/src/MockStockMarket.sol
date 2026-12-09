// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title MockStockMarket
/// @notice TESTNET-ONLY fixed-price desk that sells NVDA-DEMO for test dollars. It is not a DEX,
///         has no external liquidity and its price is an operator-set TEST price. It is never the
///         official Tokenized Stocks API NAV reference price.
contract MockStockMarket is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable usd;
    IERC20 public immutable stock;

    /// @notice Test execution price in USD base units (6 decimals) per 1 whole stock token (1e18 units).
    uint256 public price;

    struct Purchase {
        address buyer;
        uint256 stockAmount;
        uint256 cost;
        uint256 price;
        uint64 timestamp;
    }

    Purchase[] internal _purchases;

    event PriceSet(uint256 previousPrice, uint256 newPrice);
    event StockPurchased(
        uint256 indexed purchaseId, address indexed buyer, uint256 stockAmount, uint256 cost, uint256 price
    );
    event UsdWithdrawn(address indexed to, uint256 amount);
    event StockWithdrawn(address indexed to, uint256 amount);

    error ZeroAmount();
    error ZeroPrice();
    error InsufficientInventory(uint256 requested, uint256 available);
    error SlippageExceeded(uint256 cost, uint256 maxCost);

    constructor(address owner_, IERC20 usd_, IERC20 stock_, uint256 initialPrice) Ownable(owner_) {
        if (initialPrice == 0) revert ZeroPrice();
        usd = usd_;
        stock = stock_;
        price = initialPrice;
        emit PriceSet(0, initialPrice);
    }

    function setPrice(uint256 newPrice) external onlyOwner {
        if (newPrice == 0) revert ZeroPrice();
        emit PriceSet(price, newPrice);
        price = newPrice;
    }

    /// @notice Cost in USD units for `stockAmount`, rounded up so the desk is never underpaid.
    function quote(uint256 stockAmount) public view returns (uint256) {
        return Math.mulDiv(stockAmount, price, 1e18, Math.Rounding.Ceil);
    }

    function inventory() public view returns (uint256) {
        return stock.balanceOf(address(this));
    }

    /// @notice Buy `stockAmount` NVDA-DEMO. Reverts on zero amount, missing inventory, slippage
    ///         or insufficient USD balance/allowance (SafeERC20 bubbles the token's revert).
    function buy(uint256 stockAmount, uint256 maxCost) external nonReentrant returns (uint256 purchaseId, uint256 cost) {
        if (stockAmount == 0) revert ZeroAmount();
        uint256 available = inventory();
        if (stockAmount > available) revert InsufficientInventory(stockAmount, available);
        cost = quote(stockAmount);
        if (cost > maxCost) revert SlippageExceeded(cost, maxCost);

        purchaseId = _purchases.length;
        _purchases.push(Purchase(msg.sender, stockAmount, cost, price, uint64(block.timestamp)));

        usd.safeTransferFrom(msg.sender, address(this), cost);
        stock.safeTransfer(msg.sender, stockAmount);
        emit StockPurchased(purchaseId, msg.sender, stockAmount, cost, price);
    }

    function purchaseCount() external view returns (uint256) {
        return _purchases.length;
    }

    function purchase(uint256 id) external view returns (Purchase memory) {
        return _purchases[id];
    }

    /// @notice Operator recycles test dollars between demo runs.
    function withdrawUsd(address to, uint256 amount) external onlyOwner {
        usd.safeTransfer(to, amount);
        emit UsdWithdrawn(to, amount);
    }

    function withdrawStock(address to, uint256 amount) external onlyOwner {
        stock.safeTransfer(to, amount);
        emit StockWithdrawn(to, amount);
    }
}
