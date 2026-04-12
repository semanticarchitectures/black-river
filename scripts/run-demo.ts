#!/usr/bin/env ts-node
/**
 * run-demo.ts — Phase 1 end-to-end demo
 *
 * Runs a complete CNP procurement cycle:
 *   Consumer (Vermont Realty Group) posts a construction site drone surveillance requirement.
 *   Broker discovers 3 simulated producers, collects bids, evaluates, and awards.
 *   Winner (Beta Aerial Services on balanced criteria) executes and delivers.
 *   Payment settles in simulated USDC on the local Hardhat chain.
 *   Audit trail is printed at the end.
 *
 * Prerequisites:
 *   1. cd packages/contracts && npx hardhat compile
 *   2. npx hardhat node   (in a separate terminal)
 *   3. ts-node scripts/run-demo.ts
 */

import { setupLocalChain } from './setup';
import {
  AlphaProducer,
  BetaProducer,
  GammaProducer,
  ConsumerSimulator,
  constructionSiteScenario,
  MppClientSimulator,
  HardhatChainAdapter,
} from '../packages/simulators/src';
import { BrokerAgent } from '../packages/broker/src';

async function main() {
  console.log('\n═══════════════════════════════════════════════════════');
  console.log('  PROJECT BLACK RIVER — Phase 1 Demo');
  console.log('  Construction Site Drone Surveillance');
  console.log('═══════════════════════════════════════════════════════\n');

  // ── 1. Setup chain ────────────────────────────────────────────────────
  const chain = await setupLocalChain();
  console.log(`\nAuditLog address: ${chain.auditLogAddress}`);
  console.log(`  (view with: ts-node packages/audit-viewer/src/viewer.ts --audit-log ${chain.auditLogAddress})\n`);

  // ── 2. Instantiate simulators ─────────────────────────────────────────
  // Hardhat accounts 2/3/4 are used as producer wallets (receive USDC payment)
  const ALPHA_ADDRESS = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';
  const BETA_ADDRESS  = '0x90F79bf6EB2c4f870365E785982E1f101E93b906';
  const GAMMA_ADDRESS = '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65';

  const producers = [
    new AlphaProducer(ALPHA_ADDRESS, 300),  // 300ms simulated execution time
    new BetaProducer(BETA_ADDRESS, 300),
    new GammaProducer(GAMMA_ADDRESS, 300),
  ];

  const brokerAddress = await chain.brokerSigner.getAddress();
  const consumerAddress = await chain.consumerSigner.getAddress();

  const chainAdapter = new HardhatChainAdapter({
    provider: chain.provider,
    brokerSigner: chain.brokerSigner,
    consumerSigner: chain.consumerSigner,
    brokerAddress,
    auditLogAddress: chain.auditLogAddress,
    usdcAddress: chain.usdcAddress,
    procurementBytecode: chain.procurementBytecode,
  });

  const mppClient = new MppClientSimulator();

  const consumer = new ConsumerSimulator(
    constructionSiteScenario(consumerAddress)
  );

  // ── 3. Configure broker ────────────────────────────────────────────────
  const broker = new BrokerAgent(
    {
      brokerId: 'black-river-broker-v1',
      bidDeadlineMs: 2000,
      maxReSolicitations: 1,
      evaluationCriteria: {
        priceWeight: 0.40,
        availabilityWeight: 0.30,
        pastPerformanceWeight: 0.30,
        minimumPastPerformanceScore: 0.65,
      },
    },
    producers,
    chainAdapter,
    mppClient
  );

  // ── 4. Run the cycle ───────────────────────────────────────────────────
  console.log('Starting procurement cycle...\n');
  const result = await broker.runCycle(consumer);

  // ── 5. Print outcome ───────────────────────────────────────────────────
  console.log('\n─────────────────────────────────────────────────────────');
  if (result.success) {
    console.log('✓ CYCLE SUCCEEDED');
    console.log(`  Requirement:  ${result.requirementId}`);
    console.log(`  Contract:     ${result.contractAddress}`);
    console.log(`  Winner:       ${result.awardedProducerId}`);
    console.log(`  Payment tx:   ${result.paymentTxHash}`);
  } else {
    console.log('✗ CYCLE FAILED');
    console.log(`  Requirement:  ${result.requirementId}`);
    console.log(`  Reason:       ${result.reason}`);
  }
  console.log('─────────────────────────────────────────────────────────');

  // ── 6. Print MPP payment record ────────────────────────────────────────
  if (result.success) {
    const payments = mppClient.getAllPayments();
    if (payments.length > 0) {
      console.log('\nMPP Payment Record:');
      const p = payments[0];
      console.log(`  Payment ID:   ${p.request.paymentId}`);
      console.log(`  Amount:       ${p.request.amountUsdc} USDC`);
      console.log(`  Recipient:    ${p.request.recipientAddress}`);
      console.log(`  Memo (contract): ${p.request.memoContractId}`);
      console.log(`  Status:       ${p.response.status}`);
      console.log(`  Tx hash:      ${p.response.txHash}`);
    }
  }

  console.log(`\nAudit trail: ts-node packages/audit-viewer/src/viewer.ts \\`);
  console.log(`  --audit-log ${chain.auditLogAddress} \\`);
  if (result.success) {
    console.log(`  --requirement ${result.requirementId}`);
  }
}

main().catch(err => {
  console.error('\nDemo failed:', err.message);
  if (err.message?.includes('Artifact not found')) {
    console.error('\nTo fix: cd packages/contracts && npx hardhat compile');
  }
  if (err.message?.includes('ECONNREFUSED')) {
    console.error('\nTo fix: npx hardhat node (in a separate terminal)');
  }
  process.exit(1);
});
