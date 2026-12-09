// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @title CollateralisedPut
/// @notice Fully collateralised, physically settled put options on one stock token.
///         The writer locks the ENTIRE strike obligation (quantity x strike) in dollars when the put
///         is written. On exercise the holder delivers the stock to the writer and receives the
///         locked dollars in the same transaction. No oracle is involved in settlement: the strike
///         exchange is fixed when the put is written.
/// @dev One contract holds many puts; the Bounded demo uses one series per run.
contract CollateralisedPut is ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable usd;
    IERC20 public immutable stock;
    uint256 public constant MIN_DURATION = 10 minutes;

    enum Status {
        None,
        Offered, // written and fully funded, waiting for the named buyer to pay the premium
        Active, // premium paid, holder can exercise until expiry
        Exercised,
        Released, // expired unexercised: collateral returned to writer
        Cancelled // never purchased: collateral returned to writer
    }

    struct Put {
        address writer;
        address buyer; // the only address allowed to purchase this put
        address holder; // set when purchased; the only address allowed to exercise
        uint256 quantity; // stock base units (18 decimals)
        uint256 strike; // USD base units per 1 whole stock token
        uint256 premium; // USD base units
        uint256 collateral; // USD base units locked = ceil(quantity * strike / 1e18)
        uint64 expiry;
        Status status;
    }

    mapping(uint256 => Put) internal _puts;
    uint256 public putCount;
    /// @notice Sum of collateral locked across all Offered/Active puts.
    uint256 public totalLocked;

    event PutWritten(
        uint256 indexed putId,
        address indexed writer,
        address indexed buyer,
        uint256 quantity,
        uint256 strike,
        uint256 premium,
        uint256 collateral,
        uint64 expiry
    );
    event PutPurchased(uint256 indexed putId, address indexed holder, uint256 premium);
    event PutExercised(
        uint256 indexed putId, address indexed holder, address indexed writer, uint256 stockDelivered, uint256 usdPaid
    );
    event CollateralReleased(uint256 indexed putId, address indexed writer, uint256 amount, Status finalStatus);

    error ZeroAmount();
    error ZeroAddress();
    error ExpiryTooSoon(uint64 expiry, uint256 earliest);
    error BuyerIsWriter();
    error WrongStatus(uint256 putId, Status status);
    error NotDesignatedBuyer(address caller);
    error NotHolder(address caller);
    error NotWriter(address caller);
    error PutExpired(uint256 putId, uint64 expiry);
    error PutNotExpired(uint256 putId, uint64 expiry);
    error InsufficientStock(uint256 required, uint256 available);
    error CollateralShortfall(uint256 locked, uint256 held);

    constructor(IERC20 usd_, IERC20 stock_) {
        usd = usd_;
        stock = stock_;
    }

    /// @notice Strike obligation for a put, rounded up so the writer always locks at least Q x K.
    function requiredCollateral(uint256 quantity, uint256 strike) public pure returns (uint256) {
        return Math.mulDiv(quantity, strike, 1e18, Math.Rounding.Ceil);
    }

    /// @notice Write a put for a named buyer. Pulls the full collateral from the writer.
    ///         It is impossible to create an undercollateralised put: the transfer either moves the
    ///         full amount or the whole call reverts.
    function writePut(address buyer, uint256 quantity, uint256 strike, uint256 premium, uint64 expiry)
        external
        nonReentrant
        returns (uint256 putId)
    {
        if (buyer == address(0)) revert ZeroAddress();
        if (buyer == msg.sender) revert BuyerIsWriter();
        if (quantity == 0 || strike == 0) revert ZeroAmount();
        if (expiry < block.timestamp + MIN_DURATION) revert ExpiryTooSoon(expiry, block.timestamp + MIN_DURATION);

        uint256 collateral = requiredCollateral(quantity, strike);
        putId = ++putCount;
        _puts[putId] = Put(msg.sender, buyer, address(0), quantity, strike, premium, collateral, expiry, Status.Offered);
        totalLocked += collateral;

        uint256 before = usd.balanceOf(address(this));
        usd.safeTransferFrom(msg.sender, address(this), collateral);
        uint256 received = usd.balanceOf(address(this)) - before;
        if (received < collateral) revert CollateralShortfall(collateral, received);

        emit PutWritten(putId, msg.sender, buyer, quantity, strike, premium, collateral, expiry);
    }

    /// @notice The designated buyer pays the premium to the writer and becomes the holder.
    function buyPut(uint256 putId) external nonReentrant {
        Put storage p = _puts[putId];
        if (p.status != Status.Offered) revert WrongStatus(putId, p.status);
        if (msg.sender != p.buyer) revert NotDesignatedBuyer(msg.sender);
        if (block.timestamp >= p.expiry) revert PutExpired(putId, p.expiry);

        p.status = Status.Active;
        p.holder = msg.sender;
        if (p.premium > 0) usd.safeTransferFrom(msg.sender, p.writer, p.premium);
        emit PutPurchased(putId, msg.sender, p.premium);
    }

    /// @notice Exercise: holder delivers `quantity` stock to the writer and receives the locked
    ///         strike amount, atomically. Only the holder, only once, only before expiry.
    function exercise(uint256 putId) external nonReentrant returns (uint256 usdPaid) {
        Put storage p = _puts[putId];
        if (p.status != Status.Active) revert WrongStatus(putId, p.status);
        if (msg.sender != p.holder) revert NotHolder(msg.sender);
        if (block.timestamp >= p.expiry) revert PutExpired(putId, p.expiry);
        uint256 held = stock.balanceOf(msg.sender);
        if (held < p.quantity) revert InsufficientStock(p.quantity, held);

        // Effects before interactions: the put can never be exercised twice.
        p.status = Status.Exercised;
        usdPaid = p.collateral;
        totalLocked -= usdPaid;

        uint256 writerBefore = stock.balanceOf(p.writer);
        stock.safeTransferFrom(msg.sender, p.writer, p.quantity);
        // Guard against fee-on-transfer or policy-altered transfers: writer must receive exactly Q.
        if (stock.balanceOf(p.writer) - writerBefore != p.quantity) {
            revert InsufficientStock(p.quantity, stock.balanceOf(p.writer) - writerBefore);
        }
        usd.safeTransfer(msg.sender, usdPaid);

        emit PutExercised(putId, msg.sender, p.writer, p.quantity, usdPaid);
    }

    /// @notice After expiry, an unexercised put releases its collateral to the writer. Callable by anyone.
    function releaseExpired(uint256 putId) external nonReentrant {
        Put storage p = _puts[putId];
        if (p.status != Status.Active && p.status != Status.Offered) revert WrongStatus(putId, p.status);
        if (block.timestamp < p.expiry) revert PutNotExpired(putId, p.expiry);
        p.status = Status.Released;
        totalLocked -= p.collateral;
        usd.safeTransfer(p.writer, p.collateral);
        emit CollateralReleased(putId, p.writer, p.collateral, Status.Released);
    }

    /// @notice A writer can withdraw an offer that was never purchased. Active puts cannot be cancelled.
    function cancelOffer(uint256 putId) external nonReentrant {
        Put storage p = _puts[putId];
        if (p.status != Status.Offered) revert WrongStatus(putId, p.status);
        if (msg.sender != p.writer) revert NotWriter(msg.sender);
        p.status = Status.Cancelled;
        totalLocked -= p.collateral;
        usd.safeTransfer(p.writer, p.collateral);
        emit CollateralReleased(putId, p.writer, p.collateral, Status.Cancelled);
    }

    // ---------------------------------------------------------------------- views
    function getPut(uint256 putId) external view returns (Put memory) {
        return _puts[putId];
    }

    /// @notice True when the put is a live, fully funded protection for `holder`.
    function isValidProtection(uint256 putId, address holder) public view returns (bool) {
        Put storage p = _puts[putId];
        return p.status == Status.Active && p.holder == holder && block.timestamp < p.expiry
            && p.collateral >= requiredCollateral(p.quantity, p.strike) && usd.balanceOf(address(this)) >= totalLocked;
    }
}
