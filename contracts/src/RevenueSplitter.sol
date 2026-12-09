// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {AgentPolicyRegistry} from "./AgentPolicyRegistry.sol";
import {OperatingReserve} from "./OperatingReserve.sol";
import {ICreditPool, ITreasuryFund} from "./interfaces/IBounded.sol";

/// @title RevenueSplitter
/// @notice The authoritative allocator for Bounded's research revenue. x402 payments settle directly
///         to this contract (it is the `payTo` address). An explicit `allocate` transaction then splits
///         everything it holds:
///           while debt exists: reserve 20%, debt repayment 50% (capped at the debt), treasury rest
///           with no debt:      reserve 20%, treasury 80%
///         Rounding: reserve and repayment shares round down; the treasury receives the remainder, so
///         every base unit is allocated and nothing is created.
contract RevenueSplitter is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    uint16 public constant MIN_RESERVE_BPS = 1_000;
    uint16 public constant MAX_RESERVE_BPS = 5_000;
    uint16 public constant MAX_REPAYMENT_BPS = 7_000;

    IERC20 public immutable usd;
    AgentPolicyRegistry public immutable registry;
    OperatingReserve public immutable reserve;
    ITreasuryFund public immutable treasury;
    ICreditPool public immutable creditPool;
    address public immutable borrowerVault;

    uint16 public reserveBps;
    uint16 public repaymentBps;

    struct Allocation {
        bytes32 paymentRef;
        uint256 amount;
        uint256 toReserve;
        uint256 toRepayment;
        uint256 toTreasury;
        uint256 debtBefore;
        uint64 timestamp;
    }

    Allocation[] internal _allocations;
    mapping(bytes32 => bool) public allocatedRef;
    uint256 public totalAllocated;
    uint256 public totalToReserve;
    uint256 public totalToRepayment;
    uint256 public totalToTreasury;

    event SplitSet(uint16 reserveBps, uint16 repaymentBps);
    event DirectPayment(address indexed payer, uint256 amount, bytes32 indexed paymentRef);
    event RevenueAllocated(
        uint256 indexed allocationId,
        bytes32 indexed paymentRef,
        uint256 amount,
        uint256 toReserve,
        uint256 toRepayment,
        uint256 toTreasury,
        uint256 debtBefore
    );

    error InvalidSplit();
    error NotAllocator(address caller);
    error AlreadyAllocated(bytes32 paymentRef);
    error NothingToAllocate();
    error ZeroRef();

    constructor(
        address owner_,
        IERC20 usd_,
        AgentPolicyRegistry registry_,
        OperatingReserve reserve_,
        ITreasuryFund treasury_,
        ICreditPool creditPool_,
        address borrowerVault_,
        uint16 reserveBps_,
        uint16 repaymentBps_
    ) Ownable(owner_) {
        usd = usd_;
        registry = registry_;
        reserve = reserve_;
        treasury = treasury_;
        creditPool = creditPool_;
        borrowerVault = borrowerVault_;
        _setSplit(reserveBps_, repaymentBps_);
    }

    function setSplit(uint16 reserveBps_, uint16 repaymentBps_) external onlyOwner {
        _setSplit(reserveBps_, repaymentBps_);
    }

    function _setSplit(uint16 r, uint16 p) internal {
        if (r < MIN_RESERVE_BPS || r > MAX_RESERVE_BPS || p > MAX_REPAYMENT_BPS || uint256(r) + p > BPS) {
            revert InvalidSplit();
        }
        reserveBps = r;
        repaymentBps = p;
        emit SplitSet(r, p);
    }

    /// @notice Preview how `amount` would be split right now.
    function preview(uint256 amount)
        public
        view
        returns (uint256 toReserve, uint256 toRepayment, uint256 toTreasury, uint256 debt)
    {
        debt = creditPool.debtOf(borrowerVault);
        toReserve = Math.mulDiv(amount, reserveBps, BPS);
        uint256 repayTarget = debt > 0 ? Math.mulDiv(amount, repaymentBps, BPS) : 0;
        toRepayment = Math.min(repayTarget, debt);
        toTreasury = amount - toReserve - toRepayment;
    }

    /// @notice Pay the splitter directly from a wallet and allocate in one transaction.
    function payAndAllocate(uint256 amount, bytes32 paymentRef) external nonReentrant returns (uint256 allocationId) {
        if (amount == 0) revert NothingToAllocate();
        usd.safeTransferFrom(msg.sender, address(this), amount);
        emit DirectPayment(msg.sender, amount, paymentRef);
        allocationId = _allocate(paymentRef);
    }

    /// @notice Allocate everything currently held. `paymentRef` is the x402 settlement transaction hash
    ///         (verified offchain by the research server before calling). Each ref can be used once and
    ///         allocated funds leave the contract immediately, so revenue can never be allocated twice.
    function allocate(bytes32 paymentRef) external nonReentrant returns (uint256 allocationId) {
        if (msg.sender != owner() && !registry.hasPermission(msg.sender, registry.PERM_ALLOCATE_REVENUE())) {
            revert NotAllocator(msg.sender);
        }
        allocationId = _allocate(paymentRef);
    }

    function _allocate(bytes32 paymentRef) internal returns (uint256 allocationId) {
        if (paymentRef == bytes32(0)) revert ZeroRef();
        if (allocatedRef[paymentRef]) revert AlreadyAllocated(paymentRef);
        uint256 amount = usd.balanceOf(address(this));
        if (amount == 0) revert NothingToAllocate();
        allocatedRef[paymentRef] = true;

        (uint256 toReserve, uint256 toRepayment, uint256 toTreasury, uint256 debt) = preview(amount);

        allocationId = _allocations.length;
        _allocations.push(Allocation(paymentRef, amount, toReserve, toRepayment, toTreasury, debt, uint64(block.timestamp)));
        totalAllocated += amount;
        totalToReserve += toReserve;
        totalToRepayment += toRepayment;
        totalToTreasury += toTreasury;

        if (toReserve > 0) {
            usd.forceApprove(address(reserve), toReserve);
            reserve.fund(toReserve);
        }
        if (toRepayment > 0) {
            usd.forceApprove(address(creditPool), toRepayment);
            creditPool.repay(borrowerVault, toRepayment);
        }
        if (toTreasury > 0) {
            usd.forceApprove(address(treasury), toTreasury);
            treasury.fund(toTreasury, "research revenue");
        }
        emit RevenueAllocated(allocationId, paymentRef, amount, toReserve, toRepayment, toTreasury, debt);
    }

    function allocationCount() external view returns (uint256) {
        return _allocations.length;
    }

    function allocation(uint256 id) external view returns (Allocation memory) {
        return _allocations[id];
    }

    function pendingRevenue() external view returns (uint256) {
        return usd.balanceOf(address(this));
    }
}
