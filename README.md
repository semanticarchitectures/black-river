# Project Black River

An autonomous drone surveillance procurement platform built on the **Contract Net Protocol (CNP)**. A broker agent orchestrates competitive bidding between drone operators, enforces stage-gated contracts on a local Ethereum blockchain, holds payment in USDC escrow, and releases funds upon verified delivery.

Phase 1 runs entirely in software — simulated producers, consumer, and payments on a local Hardhat blockchain. Later phases swap in real Tempo testnet contracts and real drone operator integrations with zero changes to the broker logic.

---

## Architecture

```
Consumer ──→ BrokerAgent ──→ ProducerAdapter (×N)
                  │
                  ├──→ ChainAdapter ──→ ProcurementContract (Solidity)
                  │                └──→ AuditLog (Solidity)
                  └──→ MppClient (payment authorization)
```

Every component is coded to an interface in `packages/core`. The broker never imports from simulators or concrete implementations — all dependencies are injected at startup.

| Package | Role |
|---|---|
| `packages/core` | Canonical interfaces, CNP message schema, stage definitions |
| `packages/contracts` | Solidity contracts (ProcurementContract, AuditLog, MockUSDC) + Hardhat tests |
| `packages/broker` | BrokerAgent, Evaluator, BidCollector — pure business logic |
| `packages/simulators` | HardhatChainAdapter, simulated producer/consumer/MPP agents |
| `packages/audit-viewer` | CLI audit trail viewer |
| `scripts/` | Demo entry points |

---

## CNP Stage Machine

```
TASK_ANNOUNCEMENT → BID_SUBMISSION → AWARD → EXECUTION → DELIVERY → PAYMENT
                                                                    ↓
                                                               FAILED (any stage)
```

Each transition is enforced on-chain by `ProcurementContract`. USDC escrow is deposited after AWARD and released atomically at PAYMENT. Every stage is recorded in the append-only `AuditLog` contract by the broker EOA.

---

## Quick Start

### Prerequisites

- Node.js 20+
- npm 10+

```bash
npm install
cd packages/contracts && npx hardhat compile
```

### Run the Phase 1 Demo

**Terminal 1** — start the local blockchain:
```bash
cd packages/contracts && npx hardhat node
```

**Terminal 2** — run the procurement cycle:
```bash
npm run demo
```

Expected output: Vermont Realty Group posts an 8-hour construction site surveillance requirement. Three drone operators bid. Beta Aerial Services wins on balanced price/availability/performance criteria. $420 USDC moves from consumer escrow to the winner's wallet.

### Run the Failure Scenario

All producers bid over the $500 budget ceiling. Broker re-solicits once, still gets no qualifying bids, and fails the contract gracefully.

```bash
npm run demo:failure
```

### View the Audit Trail

The demo prints the AuditLog contract address and requirement ID at completion:

```bash
npx ts-node -r tsconfig-paths/register packages/audit-viewer/src/viewer.ts \
  --audit-log <address> \
  --requirement <REQ-xxxxx>
```

### Run Contract Tests

```bash
cd packages/contracts && npx hardhat test
```

34 tests covering the full ProcurementContract stage machine, escrow mechanics, authorization, and failure paths.

---

## The Three Simulated Producers

| Producer | Price | Mobilization | Past Performance |
|---|---|---|---|
| Alpha Drone Co | $380 | 90 min | 0.72 |
| Beta Aerial Services | $420 | 30 min | 0.91 |
| Gamma Precision Air | $490 | 15 min | 0.95 |

Evaluation criteria (demo defaults): price 40%, availability 30%, past performance 30%, minimum past performance 0.65. Beta wins; Alpha is disqualified in some configurations for falling below the minimum past performance threshold.

---

## Docs

- [`docs/initial_demo_summary.md`](docs/initial_demo_summary.md) — detailed walkthrough of every step the demo performs
- [`docs/black_river_demo_plan.pdf`](docs/black_river_demo_plan.pdf) — original planning document

---

## Roadmap

| Phase | Description | Status |
|---|---|---|
| 1 | Full emulation — Hardhat blockchain, simulated producers/consumer/MPP | ✅ Complete |
| 2 | Tempo testnet — swap `HardhatChainAdapter` for `TempoChainAdapter` | Planned |
| 3 | Real producer integrations — implement `ProducerAdapter` in real operator systems | Planned |
| 4 | Consumer web UI — replace `ConsumerSimulator` with a real frontend | Planned |
