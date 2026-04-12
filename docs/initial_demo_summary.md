# Project Black River — Phase 1 Demo Summary

## Overview

The Phase 1 demo runs a complete Contract Net Protocol (CNP) procurement cycle entirely in software on a local Hardhat blockchain. No real network connections, no real money, no physical drones — every component is simulated but implements the exact same interface that will be used with real counterparts in later phases.

The scenario: **Vermont Realty Group** (the consumer) needs 8 hours of drone surveillance over a Burlington, VT construction site. Three competing drone operators bid for the contract. The broker evaluates bids, awards the contract on-chain, holds payment in escrow, confirms delivery, and releases funds.

---

## How to Run

**Terminal 1** — start the local blockchain:
```bash
cd packages/contracts && npx hardhat node
```

**Terminal 2** — run the demo:
```bash
npx ts-node -r tsconfig-paths/register scripts/run-demo.ts
```

**Audit trail viewer** (after the demo completes, using the address printed by the demo):
```bash
npx ts-node -r tsconfig-paths/register packages/audit-viewer/src/viewer.ts \
  --audit-log <AuditLog address> \
  --requirement <REQ-xxxxx>
```

**Failure scenario** (all producers bid over budget):
```bash
npx ts-node -r tsconfig-paths/register scripts/run-failure-scenario.ts
```

---

## What the Demo Does — Step by Step

### 1. Chain Setup (`scripts/setup.ts`)

- Connects to the local Hardhat node at `http://localhost:8545`
- Uses two well-known Hardhat test accounts: account 0 (broker) and account 1 (consumer), both wrapped in `NonceManager` to prevent nonce collisions
- Deploys **MockUSDC** (ERC-20 with 6 decimals) and mints **5,000 USDC** to the consumer
- Deploys **AuditLog** with the broker EOA as the authorized writer
- Loads the **ProcurementContract** bytecode for per-cycle deployment

### 2. Simulator Instantiation (`scripts/run-demo.ts`)

Three simulated producer agents are created, each backed by a real Hardhat test account (accounts 2, 3, 4) to receive USDC payment:

| Producer | ID | Price | Mobilization | Past Performance |
|---|---|---|---|---|
| AlphaProducer | `alpha-drone-co` | $380.00 | 90 min | 0.72 |
| BetaProducer | `beta-aerial-services` | $420.00 | 30 min | 0.91 |
| GammaProducer | `gamma-precision-air` | $490.00 | 15 min | 0.95 |

A `HardhatChainAdapter` wraps all blockchain calls. An `MppClientSimulator` handles the payment authorization layer (immediately settles in Phase 1). A `ConsumerSimulator` posts the requirement and auto-approves the award.

### 3. The CNP Procurement Cycle (`BrokerAgent.runCycle`)

The `BrokerAgent` orchestrates the following sequence:

#### Stage 1 — TASK_ANNOUNCEMENT
- Consumer submits the service requirement: 8-hour drone surveillance, Burlington VT, budget ceiling **$500 USDC**
- Broker deploys a fresh **ProcurementContract** on-chain for this cycle (starts in `TASK_ANNOUNCEMENT` stage)

#### Stage 2 — BID_SUBMISSION
- Broker calls `transitionContract → openBidding()` on the ProcurementContract, advancing on-chain state
- Broker writes a `BID_SUBMISSION` entry to the AuditLog (broker EOA is the authorized writer)
- Broker broadcasts a `TaskAnnouncementMessage` to all three producers concurrently with a 2-second deadline
- All three producers respond with proposals; each proposal includes price breakdown, availability window, sensor capabilities, and past performance score

#### Evaluation
- `Evaluator` scores all proposals using weighted criteria:
  - **Price:** 40% weight (inverse normalized — lower price scores higher)
  - **Availability / mobilization time:** 30% weight
  - **Past performance:** 30% weight
  - Minimum past performance threshold: 0.65 (Alpha passes; all pass)
- Alpha is disqualified for nothing — it passes the 0.65 threshold but scores lower on availability
- **Beta wins** (balanced criteria): mid-price + fast mobilization + high past performance gives the best composite score

#### Stage 3 — AWARD
- Broker calls `award(betaWalletAddress)` on the ProcurementContract, recording the winner's address on-chain
- AuditLog entry written with score and price metadata
- Beta receives an `AwardMessage` (off-chain acknowledgement)
- Alpha and Gamma receive `RejectionMessage` (reason: `OUTSCORED`)
- Consumer is notified and auto-approves

#### Escrow
- Consumer approves the ProcurementContract to spend $420 USDC from their wallet
- Consumer calls `depositEscrow(420 USDC)` — funds locked in the contract

#### Stage 4 — EXECUTION
- Broker calls `startExecution()` on the ProcurementContract (verifies escrow is present before advancing)
- AuditLog entry written

#### Stage 5 — DELIVERY
- Broker waits for Beta's delivery report (simulated with a 300ms delay)
- Beta returns a `DeliveryReportMessage` with a simulated evidence URI (`sim://delivery/...`)
- Broker calls `recordDelivery()` on the ProcurementContract
- AuditLog entry written with evidence URI

#### Stage 6 — PAYMENT
- Broker calls `verifyDelivery()` on the ProcurementContract
- Contract atomically zeroes escrow, transfers **$420 USDC to Beta's wallet**, and transitions to `PAYMENT` stage
- Broker calls `mpp.initiatePayment(...)` — the MPP authorization layer records a settled payment record
- Consumer receives a `DeliveryVerificationMessage` confirming acceptance and the payment tx hash

### 4. Output

The demo prints:
- Contract deployment address and AuditLog address
- Stage-by-stage progress with scores and prices
- Final cycle result: requirement ID, contract address, winner ID, payment tx hash
- MPP payment record: payment ID, amount, recipient, status

---

## On-Chain Contracts

### ProcurementContract
One instance per procurement cycle. Enforces the CNP stage machine and holds USDC in escrow. Only the broker EOA may call state-transition functions. The stage machine cannot be skipped — attempting an invalid transition reverts with `InvalidStageTransition`.

```
TASK_ANNOUNCEMENT → BID_SUBMISSION → AWARD → EXECUTION → DELIVERY → PAYMENT
                                                                    ↓
                                                               FAILED (any stage)
```

Escrow is released atomically with the `PAYMENT` transition via `verifyDelivery()`. If `failContract()` is called at any point, escrowed funds are returned to the consumer.

### AuditLog
Append-only event log. One shared instance per demo run. The broker EOA is the sole authorized writer. Each stage transition writes one entry with: requirement ID, stage, participant addresses, conversation ID, and structured metadata JSON. Entries are permanent and queryable by requirement ID.

### MockUSDC
Standard ERC-20 with 6 decimals and a `mint()` function for testing. Consumer starts with 5,000 USDC; after a successful cycle, 420 USDC moves to Beta's wallet.

---

## Failure Scenario (`run-failure-scenario.ts`)

Three `OverBudgetProducer` instances always bid $600, above the $500 ceiling. The broker:
1. Receives three proposals, all disqualified for `PRICE_EXCEEDED_BUDGET`
2. Calls `failContract('NO_QUALIFYING_BIDS_RESOLICITING')` and re-solicits once (configurable via `maxReSolicitations`)
3. On the second attempt, still no qualifying bids
4. Calls `failContract('NO_QUALIFYING_BIDS')` — no escrow was deposited so no refund needed
5. Returns `CycleFailure` with `reason: 'NO_QUALIFYING_BIDS'`

---

## Package Structure

| Package | Role |
|---|---|
| `packages/core` | Canonical interfaces and CNP message schema; no implementations |
| `packages/contracts` | Solidity contracts + Hardhat test suite (34 tests passing) |
| `packages/broker` | `BrokerAgent`, `Evaluator`, `BidCollector` — pure business logic |
| `packages/simulators` | `HardhatChainAdapter`, producer/consumer/MPP simulators |
| `packages/audit-viewer` | CLI viewer for the on-chain audit trail |
| `scripts/` | `setup.ts`, `run-demo.ts`, `run-failure-scenario.ts` |

---

## Phase 1 Exit Criteria Status

| Criterion | Status |
|---|---|
| End-to-end CNP happy path completes without error | ✓ |
| All three producers bid; correct winner selected | ✓ |
| USDC escrow deposited and released on-chain | ✓ |
| All stage transitions recorded in AuditLog | ✓ |
| Audit trail readable via viewer | ✓ |
| Failure path (no qualifying bids) handled gracefully | ✓ |
| All Solidity contract tests passing (34/34) | ✓ |
| Broker depends only on `@black-river/core` interfaces | ✓ |
