#!/usr/bin/env ts-node
/**
 * run-failure-scenario.ts — Phase 1 failure path demo
 *
 * Demonstrates broker behavior when no qualifying bids are received.
 * Producers are configured to bid above the budget ceiling.
 * Broker re-solicits once, still gets no qualifying bids, calls failContract.
 * Escrow (if any) is returned to consumer.
 *
 * Exit criteria validation: broker fails gracefully with NO_QUALIFYING_BIDS.
 */

import { setupLocalChain } from './setup';
import {
  BaseProducerSimulator,
  ProducerProfile,
  ConsumerSimulator,
  constructionSiteScenario,
  MppClientSimulator,
  HardhatChainAdapter,
} from '../packages/simulators/src';
import { BrokerAgent } from '../packages/broker/src';

// Producers that always bid over the budget ceiling
class OverBudgetProducer extends BaseProducerSimulator {
  constructor(id: string, walletAddress: string) {
    const profile: ProducerProfile = {
      producerId: id,
      walletAddress,
      priceUsdc: '600.00', // Budget ceiling is 500.00
      mobilizationTimeMinutes: 30,
      pastPerformanceScore: 0.90,
      droneModels: ['DJI Matrice 300'],
      sensorTypes: ['CAMERA'],
      maxFlightTimeMinutes: 55,
      certificationsHeld: ['FAA Part 107'],
      deliveryDelayMs: 100,
    };
    super(profile);
  }
}

async function main() {
  console.log('\n═══════════════════════════════════════════════════════');
  console.log('  PROJECT BLACK RIVER — Failure Scenario');
  console.log('  No Qualifying Bids (all producers over budget)');
  console.log('═══════════════════════════════════════════════════════\n');

  const chain = await setupLocalChain();

  const producers = [
    new OverBudgetProducer('over-budget-1', '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC'),
    new OverBudgetProducer('over-budget-2', '0x90F79bf6EB2c4f870365E785982E1f101E93b906'),
    new OverBudgetProducer('over-budget-3', '0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65'),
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

  const broker = new BrokerAgent(
    {
      brokerId: 'black-river-broker-v1',
      bidDeadlineMs: 1000,
      maxReSolicitations: 1,
      evaluationCriteria: {
        priceWeight: 0.40,
        availabilityWeight: 0.30,
        pastPerformanceWeight: 0.30,
      },
    },
    producers,
    chainAdapter,
    new MppClientSimulator()
  );

  const consumer = new ConsumerSimulator(
    constructionSiteScenario(consumerAddress)
  );

  console.log('Starting failure scenario...\n');
  const result = await broker.runCycle(consumer);

  console.log('\n─────────────────────────────────────────────────────────');
  if (!result.success && result.reason === 'NO_QUALIFYING_BIDS') {
    console.log('✓ EXPECTED FAILURE: NO_QUALIFYING_BIDS');
    console.log('  Broker re-solicited once, then failed gracefully.');
    console.log('  Escrow returned to consumer (if any was deposited).');
  } else if (!result.success) {
    console.log(`✗ UNEXPECTED FAILURE: ${result.reason}`);
    process.exit(1);
  } else {
    console.log('✗ EXPECTED FAILURE BUT GOT SUCCESS — scenario misconfigured');
    process.exit(1);
  }
  console.log('─────────────────────────────────────────────────────────');
}

main().catch(err => {
  console.error('\nFailure scenario error:', err.message);
  process.exit(1);
});
