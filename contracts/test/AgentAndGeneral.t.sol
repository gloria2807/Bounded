// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {BoundedBase} from "./BoundedBase.t.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {AgentPolicyRegistry} from "../src/AgentPolicyRegistry.sol";
import {TreasuryVault} from "../src/TreasuryVault.sol";
import {MockStockMarket} from "../src/MockStockMarket.sol";
import {CollateralisedPut} from "../src/CollateralisedPut.sol";
import {ProtectedCreditVault} from "../src/ProtectedCreditVault.sol";
import {CreditPool} from "../src/CreditPool.sol";
import {BoundedTestUSD} from "../src/BoundedTestUSD.sol";

contract AgentPermissionTest is BoundedBase {
    function test_AgentCannotChangeItsOwnPermissionsOrLimits() public {
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        registry.setPermissions(type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        registry.setLimits(AgentPolicyRegistry.Limits(type(uint256).max, 0, 0, 0, 0));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        registry.setAgent(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        registry.unpauseBorrowing();
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        registry.transferOwnership(agent);
        vm.stopPrank();
    }

    function test_AgentCannotChangeRiskParameters() public {
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        pool.setRiskParams(CreditPool.RiskParams(8_000, 0, 0, 0, 365 days));
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        pool.setVaultApproval(attacker, true);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        splitter.setSplit(1_000, 0);
        vm.stopPrank();
    }

    function test_AgentCannotExceedSpendingLimits() public {
        vm.prank(owner);
        registry.setLimits(AgentPolicyRegistry.Limits(1_000e6, 100e6, 1_500e6, 5e6, 200e6));
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.LimitExceeded.selector, 1_800e6, 1_000e6));
        treasury.buyStock(QTY, type(uint256).max);

        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.LimitExceeded.selector, 500e6, 200e6));
        treasury.moveUsdToCreditVault(500e6);
    }

    function test_AgentCannotBuyPutWithPremiumAboveLimit() public {
        _buyStockToVault();
        vm.prank(writer);
        uint256 id = puts.writePut(address(vault), QTY, STRIKE, 150e6, uint64(block.timestamp + 7 days));
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.LimitExceeded.selector, 150e6, 100e6));
        vault.buyProtection(id);
    }

    function test_AgentCannotProtectStockItDoesNotHold() public {
        uint256 id = _writePut(uint64(block.timestamp + 7 days));
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(ProtectedCreditVault.UncoveredPut.selector, QTY, 0));
        vault.buyProtection(id);
    }

    function test_AgentCannotBorrowBeyondCreditLimit() public {
        _protect();
        vm.prank(agent);
        vm.expectRevert(
            abi.encodeWithSelector(CreditPool.ExceedsCreditLimit.selector, 1_120e6 + 1, CREDIT_LIMIT, CREDIT_LIMIT)
        );
        vault.borrow(1_120e6 + 1, uint64(block.timestamp + 3 days));
    }

    function test_AgentPerDrawLimitApplies() public {
        _protect();
        vm.prank(owner);
        registry.setLimits(AgentPolicyRegistry.Limits(2_000e6, 100e6, 500e6, 5e6, 200e6));
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.LimitExceeded.selector, 800e6, 500e6));
        vault.borrow(800e6, uint64(block.timestamp + 3 days));
    }

    function test_AgentCannotExerciseExpiredOption() public {
        _protect();
        vm.warp(block.timestamp + 7 days);
        vm.prank(agent);
        vm.expectRevert();
        vault.exercisePut();
    }

    function test_AgentCannotWithdrawProtectedCollateral() public {
        _protectAndBorrow();
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        vault.withdrawStock(agent, 1e18);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        vault.withdrawUsd(agent, 1e6);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, agent));
        treasury.governanceWithdraw(IERC20(address(usd)), agent, 1e6);
        vm.stopPrank();
    }

    function test_RevokedPermissionBlocksAction() public {
        uint256 perms = registry.agentPermissions() & ~registry.PERM_BUY_STOCK();
        uint256 buyPerm = registry.PERM_BUY_STOCK();
        vm.prank(owner);
        registry.setPermissions(perms);
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.MissingPermission.selector, agent, buyPerm));
        treasury.buyStock(QTY, type(uint256).max);
    }

    function test_AgentCanPauseButNotUnpause() public {
        vm.prank(agent);
        registry.pauseBorrowing("shock");
        assertTrue(registry.borrowingPaused());
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAuthorisedToPause.selector, attacker));
        registry.pauseBorrowing("x");
        vm.prank(owner);
        registry.unpauseBorrowing();
        assertFalse(registry.borrowingPaused());
    }

    function test_UnauthorizedCallersRejectedEverywhere() public {
        vm.startPrank(attacker);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        treasury.buyStock(1e18, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        treasury.moveStockToCreditVault(1);
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        vault.borrow(1, uint64(block.timestamp + 1 days));
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        vault.exercisePut();
        vm.expectRevert(abi.encodeWithSelector(AgentPolicyRegistry.NotAgent.selector, attacker));
        vault.buyProtection(1);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        stock.mint(attacker, 1);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        market.setPrice(1);
        vm.stopPrank();
    }
}

contract GeneralTest is BoundedBase {
    function test_ZeroAmountsRejected() public {
        vm.startPrank(agent);
        vm.expectRevert(TreasuryVault.ZeroAmount.selector);
        treasury.buyStock(0, 0);
        vm.expectRevert(TreasuryVault.ZeroAmount.selector);
        treasury.moveStockToCreditVault(0);
        vm.stopPrank();
        vm.expectRevert(MockStockMarket.ZeroAmount.selector);
        market.buy(0, 0);
        vm.expectRevert(CreditPool.ZeroAmount.selector);
        pool.deposit(0);
    }

    function _raiseBuyLimit() internal {
        vm.prank(owner);
        registry.setLimits(AgentPolicyRegistry.Limits(100_000e6, 100e6, 1_500e6, 5e6, 200e6));
    }

    function test_InsufficientTreasuryFunds() public {
        _raiseBuyLimit();
        vm.prank(agent);
        vm.expectRevert(abi.encodeWithSelector(TreasuryVault.InsufficientTreasuryFunds.selector, 2_160e6, 2_000e6));
        treasury.buyStock(12e18, type(uint256).max);
    }

    function test_MarketRejectsMissingInventoryAndSlippage() public {
        _raiseBuyLimit();
        vm.prank(owner);
        usd.mint(address(treasury), 20_000e6);
        vm.startPrank(agent);
        vm.expectRevert(abi.encodeWithSelector(MockStockMarket.InsufficientInventory.selector, 101e18, 100e18));
        treasury.buyStock(101e18, type(uint256).max);
        vm.expectRevert(abi.encodeWithSelector(MockStockMarket.SlippageExceeded.selector, 1_800e6, 1_700e6));
        treasury.buyStock(QTY, 1_700e6);
        vm.stopPrank();
    }

    function test_MarketRejectsInsufficientFunds() public {
        vm.prank(attacker);
        usd.approve(address(market), type(uint256).max);
        vm.prank(attacker);
        vm.expectRevert();
        market.buy(1e18, type(uint256).max);
    }

    function test_TreasuryRecordsAcquisition() public {
        vm.prank(agent);
        treasury.buyStock(QTY, type(uint256).max);
        TreasuryVault.Acquisition memory a = treasury.acquisition(0);
        assertEq(a.stockAmount, QTY);
        assertEq(a.cost, 1_800e6);
        assertEq(a.price, PRICE);
        assertEq(treasury.totalCostBasis(), 1_800e6);
        assertEq(stock.balanceOf(address(treasury)), QTY);
    }

    function test_OneTimeWiring() public {
        vm.startPrank(owner);
        vm.expectRevert(TreasuryVault.CreditVaultAlreadySet.selector);
        treasury.setCreditVault(attacker);
        vm.expectRevert(ProtectedCreditVault.CreditPoolAlreadySet.selector);
        vault.setCreditPool(CreditPool(attacker));
        vm.stopPrank();
    }

    function test_InvalidAddressesRejected() public {
        vm.prank(owner);
        vm.expectRevert(AgentPolicyRegistry.ZeroAddress.selector);
        registry.setAgent(address(0));
    }

    function test_MultiplierChangesShareEquivalentBalance() public {
        vm.prank(owner);
        stock.mint(customer, 10e18);
        assertEq(stock.balanceOfUI(customer), 10e18);
        vm.prank(owner);
        stock.setMultiplier(1.05e18); // e.g. a 5% stock dividend paid via multiplier
        assertEq(stock.balanceOf(customer), 10e18, "raw balance unchanged");
        assertEq(stock.balanceOfUI(customer), 10.5e18, "share-equivalent balance updated");
        assertEq(stock.fromUIAmount(stock.toUIAmount(7e18)), 7e18);
    }

    function test_ReentrancyFromMaliciousStockIsBlocked() public {
        ReentrantToken evil = new ReentrantToken();
        CollateralisedPut evilPuts = new CollateralisedPut(IERC20(address(usd)), IERC20(address(evil)));
        address w = makeAddr("evilWriter");
        address holder = address(evil); // the token itself will hold & exercise
        vm.prank(owner);
        usd.mint(w, 1_000e6);
        vm.startPrank(w);
        usd.approve(address(evilPuts), type(uint256).max);
        uint256 id = evilPuts.writePut(holder, 1e18, 100e6, 0, uint64(block.timestamp + 1 days));
        vm.stopPrank();
        evil.arm(evilPuts, id);
        evil.mintTo(holder, 1e18);
        vm.prank(holder);
        evilPuts.buyPut(id);
        vm.prank(holder);
        evil.approve(address(evilPuts), type(uint256).max);
        // During exercise the token re-enters exercise(); ReentrancyGuard reverts the whole call.
        vm.prank(holder);
        vm.expectRevert();
        evilPuts.exercise(id);
        assertEq(uint8(evilPuts.getPut(id).status), uint8(CollateralisedPut.Status.Active));
        assertEq(usd.balanceOf(address(evilPuts)), 100e6, "collateral untouched");
    }

    function test_FailedTokenTransferRevertsExercise() public {
        FailingToken bad = new FailingToken();
        CollateralisedPut p2 = new CollateralisedPut(IERC20(address(usd)), IERC20(address(bad)));
        address w = makeAddr("w3");
        address h = makeAddr("h3");
        vm.prank(owner);
        usd.mint(w, 1_000e6);
        vm.startPrank(w);
        usd.approve(address(p2), type(uint256).max);
        uint256 id = p2.writePut(h, 1e18, 100e6, 0, uint64(block.timestamp + 1 days));
        vm.stopPrank();
        bad.mint(h, 1e18);
        vm.startPrank(h);
        p2.buyPut(id);
        bad.approve(address(p2), type(uint256).max);
        vm.expectRevert();
        p2.exercise(id);
        vm.stopPrank();
        assertEq(usd.balanceOf(address(p2)), 100e6, "no partial settlement");
    }

    // ------------------------------------------------------------- tUSD EIP-3009
    function test_TransferWithAuthorization() public {
        (address payer, uint256 pk) = makeAddrAndKey("payer");
        vm.prank(owner);
        usd.mint(payer, 1e6);
        bytes32 nonce = keccak256("n1");
        uint256 validBefore = block.timestamp + 1 hours;
        bytes32 structHash = keccak256(
            abi.encode(usd.TRANSFER_WITH_AUTHORIZATION_TYPEHASH(), payer, address(splitter), 50_000, 0, validBefore, nonce)
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", usd.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        usd.transferWithAuthorization(payer, address(splitter), 50_000, 0, validBefore, nonce, v, r, s);
        assertEq(usd.balanceOf(address(splitter)), 50_000);
        vm.expectRevert(BoundedTestUSD.AuthorizationAlreadyUsed.selector);
        usd.transferWithAuthorization(payer, address(splitter), 50_000, 0, validBefore, nonce, v, r, s);
    }

    function test_FaucetCooldown() public {
        vm.prank(customer);
        usd.faucet();
        vm.prank(customer);
        vm.expectRevert();
        usd.faucet();
        vm.warp(block.timestamp + 1 hours);
        vm.prank(customer);
        usd.faucet();
    }
}

contract ReentrantToken is ERC20 {
    CollateralisedPut internal target;
    uint256 internal targetId;

    constructor() ERC20("Evil", "EVIL") {}

    function arm(CollateralisedPut t, uint256 id) external {
        target = t;
        targetId = id;
    }

    function mintTo(address to, uint256 a) external {
        _mint(to, a);
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (address(target) != address(0) && from != address(0)) target.exercise(targetId);
    }
}

contract FailingToken is ERC20 {
    constructor() ERC20("Fail", "FAIL") {}

    function mint(address to, uint256 a) external {
        _mint(to, a);
    }

    function transferFrom(address, address, uint256) public pure override returns (bool) {
        return false;
    }
}
