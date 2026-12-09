// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {BoundedTestUSD} from "../src/BoundedTestUSD.sol";
import {MockStockToken} from "../src/MockStockToken.sol";
import {MockStockMarket} from "../src/MockStockMarket.sol";
import {AgentPolicyRegistry} from "../src/AgentPolicyRegistry.sol";
import {TreasuryVault} from "../src/TreasuryVault.sol";
import {OperatingReserve} from "../src/OperatingReserve.sol";
import {CollateralisedPut} from "../src/CollateralisedPut.sol";
import {ProtectedCreditVault} from "../src/ProtectedCreditVault.sol";
import {CreditPool} from "../src/CreditPool.sol";
import {RevenueSplitter} from "../src/RevenueSplitter.sol";
import {ICreditPool, ITreasuryFund} from "../src/interfaces/IBounded.sol";

/// @dev Deploys the full Bounded system with the hackathon scenario numbers.
abstract contract BoundedBase is Test {
    // Scenario: 10 NVDA-DEMO @ $180, put strike $160 x 10, max LTV 70% -> credit limit $1,120.
    uint256 internal constant QTY = 10e18;
    uint256 internal constant PRICE = 180e6;
    uint256 internal constant STRIKE = 160e6;
    uint256 internal constant PREMIUM = 24e6;
    uint256 internal constant PROTECTED_VALUE = 1_600e6;
    uint256 internal constant CREDIT_LIMIT = 1_120e6;
    uint256 internal constant BORROW = 800e6;
    uint32 internal constant BUFFER = 1 days;

    bytes32 internal constant CAT_DATA = keccak256("DATA_PROVIDER");
    bytes32 internal constant CAT_COMPUTE = keccak256("COMPUTE");

    address internal owner = makeAddr("owner");
    address internal agent = makeAddr("agent");
    address internal writer = makeAddr("writer");
    address internal lender = makeAddr("lender");
    address internal customer = makeAddr("customer");
    address internal attacker = makeAddr("attacker");
    address internal dataVendor = makeAddr("dataVendor");
    address internal computeVendor = makeAddr("computeVendor");

    BoundedTestUSD internal usd;
    MockStockToken internal stock;
    MockStockMarket internal market;
    AgentPolicyRegistry internal registry;
    TreasuryVault internal treasury;
    OperatingReserve internal reserve;
    CollateralisedPut internal puts;
    ProtectedCreditVault internal vault;
    CreditPool internal pool;
    RevenueSplitter internal splitter;

    function setUp() public virtual {
        vm.warp(1_750_000_000);
        usd = new BoundedTestUSD(owner);
        stock = new MockStockToken(owner);

        uint256 allPerms = (1 << 11) - 1;
        registry = new AgentPolicyRegistry(
            owner,
            agent,
            allPerms,
            AgentPolicyRegistry.Limits({
                maxStockPurchase: 2_000e6,
                maxPutPremium: 100e6,
                maxBorrowPerDraw: 1_500e6,
                maxExpense: 50e6,
                maxTreasuryTransfer: 200e6
            })
        );

        market = new MockStockMarket(owner, IERC20(address(usd)), IERC20(address(stock)), PRICE);
        treasury = new TreasuryVault(owner, IERC20(address(usd)), IERC20(address(stock)), registry, market);
        puts = new CollateralisedPut(IERC20(address(usd)), IERC20(address(stock)));
        vault = new ProtectedCreditVault(
            owner, IERC20(address(usd)), IERC20(address(stock)), registry, puts, ITreasuryFund(address(treasury))
        );
        pool = new CreditPool(
            owner,
            IERC20(address(usd)),
            registry,
            CreditPool.RiskParams({
                maxLtvBps: 7_000,
                haircutBps: 0,
                aprBps: 800,
                maturityBuffer: BUFFER,
                maxLoanDuration: 30 days
            })
        );
        reserve = new OperatingReserve(owner, IERC20(address(usd)), registry);
        splitter = new RevenueSplitter(
            owner,
            IERC20(address(usd)),
            registry,
            reserve,
            ITreasuryFund(address(treasury)),
            ICreditPool(address(pool)),
            address(vault),
            2_000,
            5_000
        );

        vm.startPrank(owner);
        vault.setCreditPool(ICreditPool(address(pool)));
        vault.setOperatingReserve(address(reserve));
        treasury.setRevenueSource(address(splitter));
        treasury.setInvestBps(5_000);
        treasury.setCreditVault(address(vault));
        pool.setVaultApproval(address(vault), true);
        reserve.blockDestination(address(treasury));
        reserve.blockDestination(address(market));
        reserve.blockDestination(address(puts));
        reserve.blockDestination(address(vault));
        reserve.blockDestination(address(pool));
        reserve.blockDestination(address(splitter));
        reserve.setCategory(CAT_DATA, true, 2e6, "Market data subscription");
        reserve.setPayee(dataVendor, CAT_DATA);
        reserve.setCategory(CAT_COMPUTE, true, 50e6, "Compute");
        reserve.setPayee(computeVendor, CAT_COMPUTE);

        stock.mint(address(market), 100e18);
        usd.mint(owner, 2_000e6);
        usd.approve(address(treasury), 2_000e6);
        treasury.fund(2_000e6, "operator seed capital");
        usd.mint(writer, 10_000e6);
        usd.mint(lender, 5_000e6);
        usd.mint(customer, 100e6);
        vm.stopPrank();

        vm.startPrank(lender);
        usd.approve(address(pool), type(uint256).max);
        pool.deposit(3_000e6);
        vm.stopPrank();

        vm.prank(writer);
        usd.approve(address(puts), type(uint256).max);
    }

    // -------------------------------------------------------------- helpers
    function _buyStockToVault() internal {
        vm.startPrank(agent);
        treasury.buyStock(QTY, type(uint256).max);
        treasury.moveStockToCreditVault(QTY);
        treasury.moveUsdToCreditVault(PREMIUM);
        vm.stopPrank();
    }

    function _writePut(uint64 expiry) internal returns (uint256 id) {
        vm.prank(writer);
        id = puts.writePut(address(vault), QTY, STRIKE, PREMIUM, expiry);
    }

    function _protect() internal returns (uint256 id) {
        _buyStockToVault();
        id = _writePut(uint64(block.timestamp + 7 days));
        vm.prank(agent);
        vault.buyProtection(id);
    }

    function _protectAndBorrow() internal returns (uint256 id, uint64 maturity) {
        id = _protect();
        maturity = uint64(block.timestamp + 3 days);
        vm.prank(agent);
        vault.borrow(BORROW, maturity);
    }
}
