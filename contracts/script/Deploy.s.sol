// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console2} from "forge-std/Script.sol";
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

/// @notice Deploys and wires the whole Bounded system on Base Sepolia (chain 84532).
/// Env:
///   DEPLOYER_PRIVATE_KEY  owner / governance / lender / market operator
///   AGENT_ADDRESS         the agent's restricted signer
///   WRITER_ADDRESS        the demo option writer (counterparty)
///   CUSTOMER_ADDRESS      the demo research customer
///   USD_TOKEN_ADDRESS     optional: use an existing 6-decimal token (e.g. Circle USDC) instead of deploying tUSD
contract Deploy is Script {
    bytes32 internal constant CAT_DATA = keccak256("DATA_PROVIDER");
    bytes32 internal constant CAT_COMPUTE = keccak256("COMPUTE");
    /// @dev Stand-in compute provider for testnet: a fixed address nobody controls, so paid bills are visibly spent.
    address internal constant COMPUTE_VENDOR = address(uint160(uint256(keccak256("bounded.testnet.compute-vendor"))));

    struct Deployed {
        address usd;
        address stock;
        address market;
        address registry;
        address treasury;
        address reserve;
        address puts;
        address vault;
        address pool;
        address splitter;
    }

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address agent = vm.envAddress("AGENT_ADDRESS");
        address writer = vm.envAddress("WRITER_ADDRESS");
        address customer = vm.envAddress("CUSTOMER_ADDRESS");
        address usdOverride = vm.envOr("USD_TOKEN_ADDRESS", address(0));

        vm.startBroadcast(pk);
        Deployed memory d;
        bool mockUsd = usdOverride == address(0);
        d.usd = mockUsd ? address(new BoundedTestUSD(deployer)) : usdOverride;
        d.stock = address(new MockStockToken(deployer));

        d.registry = address(
            new AgentPolicyRegistry(
                deployer,
                agent,
                (1 << 11) - 1,
                AgentPolicyRegistry.Limits({
                    maxStockPurchase: 2_000e6,
                    maxPutPremium: 50e6,
                    maxBorrowPerDraw: 1_500e6,
                    maxExpense: 50e6,
                    maxTreasuryTransfer: 100e6
                })
            )
        );
        AgentPolicyRegistry registry = AgentPolicyRegistry(d.registry);
        d.market = address(new MockStockMarket(deployer, IERC20(d.usd), IERC20(d.stock), 180e6));
        d.treasury =
            address(new TreasuryVault(deployer, IERC20(d.usd), IERC20(d.stock), registry, MockStockMarket(d.market)));
        d.puts = address(new CollateralisedPut(IERC20(d.usd), IERC20(d.stock)));
        d.vault = address(
            new ProtectedCreditVault(
                deployer, IERC20(d.usd), IERC20(d.stock), registry, CollateralisedPut(d.puts), ITreasuryFund(d.treasury)
            )
        );
        d.pool = address(
            new CreditPool(
                deployer,
                IERC20(d.usd),
                registry,
                CreditPool.RiskParams({
                    maxLtvBps: 7_000,
                    haircutBps: 0,
                    aprBps: 800,
                    maturityBuffer: 1 days,
                    maxLoanDuration: 14 days
                })
            )
        );
        d.reserve = address(new OperatingReserve(deployer, IERC20(d.usd), registry));
        d.splitter = address(
            new RevenueSplitter(
                deployer,
                IERC20(d.usd),
                registry,
                OperatingReserve(d.reserve),
                ITreasuryFund(d.treasury),
                ICreditPool(d.pool),
                d.vault,
                2_000,
                5_000
            )
        );

        // Wiring
        ProtectedCreditVault(d.vault).setCreditPool(ICreditPool(d.pool));
        ProtectedCreditVault(d.vault).setOperatingReserve(d.reserve);
        TreasuryVault(d.treasury).setRevenueSource(d.splitter);
        TreasuryVault(d.treasury).setInvestBps(5_000); // 50% of revenue reaching the treasury goes into stock
        TreasuryVault(d.treasury).setCreditVault(d.vault);
        CreditPool(d.pool).setVaultApproval(d.vault, true);
        OperatingReserve reserve = OperatingReserve(d.reserve);
        reserve.blockDestination(d.treasury);
        reserve.blockDestination(d.market);
        reserve.blockDestination(d.puts);
        reserve.blockDestination(d.vault);
        reserve.blockDestination(d.pool);
        reserve.blockDestination(d.splitter);
        reserve.setCategory(CAT_DATA, true, 1e6, "Market data subscription");
        reserve.setPayee(deployer, CAT_DATA); // data vendor = operator wallet
        reserve.setCategory(CAT_COMPUTE, true, 50e6, "Compute (GPU / inference)");
        reserve.setPayee(COMPUTE_VENDOR, CAT_COMPUTE);

        // Inventory and test capital
        MockStockToken(d.stock).mint(d.market, 1_000e18);
        if (mockUsd) {
            BoundedTestUSD t = BoundedTestUSD(d.usd);
            t.mint(deployer, 5_000e6);
            t.mint(writer, 5_000e6);
            t.mint(customer, 25e6);
            IERC20(d.usd).approve(d.treasury, 2_000e6);
            TreasuryVault(d.treasury).fund(2_000e6, "operator seed capital (testnet)");
            IERC20(d.usd).approve(d.pool, 3_000e6);
            CreditPool(d.pool).deposit(3_000e6);
        }
        vm.stopBroadcast();

        _write(d, deployer, agent, writer, customer, mockUsd);
    }

    function _write(Deployed memory d, address deployer, address agent, address writer, address customer, bool mockUsd)
        internal
    {
        string memory c = "contracts";
        vm.serializeAddress(c, "USD", d.usd);
        vm.serializeAddress(c, "MockStockToken", d.stock);
        vm.serializeAddress(c, "MockStockMarket", d.market);
        vm.serializeAddress(c, "AgentPolicyRegistry", d.registry);
        vm.serializeAddress(c, "TreasuryVault", d.treasury);
        vm.serializeAddress(c, "OperatingReserve", d.reserve);
        vm.serializeAddress(c, "CollateralisedPut", d.puts);
        vm.serializeAddress(c, "ProtectedCreditVault", d.vault);
        vm.serializeAddress(c, "CreditPool", d.pool);
        string memory contracts = vm.serializeAddress(c, "RevenueSplitter", d.splitter);

        string memory r = "roles";
        vm.serializeAddress(r, "owner", deployer);
        vm.serializeAddress(r, "agent", agent);
        vm.serializeAddress(r, "writer", writer);
        vm.serializeAddress(r, "customer", customer);
        string memory roles = vm.serializeAddress(r, "computeVendor", COMPUTE_VENDOR);

        string memory root = "root";
        vm.serializeUint(root, "chainId", block.chainid);
        vm.serializeUint(root, "deployedAtBlock", block.number);
        vm.serializeUint(root, "deployedAt", block.timestamp);
        vm.serializeString(root, "usdMode", mockUsd ? "mock-tusd" : "external");
        vm.serializeString(root, "roles", roles);
        string memory json = vm.serializeString(root, "contracts", contracts);
        string memory path = string.concat(vm.projectRoot(), "/../deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(json, path);
        console2.log("Deployment manifest written to", path);
    }
}
