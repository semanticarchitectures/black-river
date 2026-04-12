#!/usr/bin/env ts-node
/**
 * Audit Trail Viewer — Phase 1
 *
 * Reads on-chain audit events from the AuditLog contract and renders
 * a human-readable procurement timeline.
 *
 * Usage:
 *   npx ts-node packages/audit-viewer/src/viewer.ts [--requirement REQ-ID] [--rpc URL]
 *
 * In Phase 1, reads from the local Hardhat node (default: http://localhost:8545).
 * In Phase 2, switch --rpc to the Tempo testnet RPC URL.
 */

import { ethers } from 'ethers';
import { CnpStage, AuditEvent } from '@black-river/core';
import { HardhatChainAdapter } from '@black-river/simulators';

const AUDIT_LOG_ABI = [
  'function getEntries(bytes32 requirementId) external view returns (tuple(bytes32 requirementId, uint8 stage, address participantA, address participantB, bytes32 conversationId, string metadataJson, uint256 timestamp, uint256 blockNumber)[])',
  'function getAllRequirementIds() external view returns (bytes32[])',
  'event ProcurementStageRecorded(bytes32 indexed requirementId, uint8 indexed stage, address indexed participantA, address participantB, bytes32 conversationId, string metadataJson, uint256 timestamp, uint256 blockNumber)',
];

const STAGE_LABELS: Record<string, string> = {
  [CnpStage.TASK_ANNOUNCEMENT]: 'TASK ANNOUNCEMENT',
  [CnpStage.BID_SUBMISSION]:    'BID SUBMISSION',
  [CnpStage.AWARD]:             'AWARD',
  [CnpStage.EXECUTION]:         'EXECUTION STARTED',
  [CnpStage.DELIVERY]:          'DELIVERY REPORTED',
  [CnpStage.PAYMENT]:           'PAYMENT SETTLED',
  [CnpStage.FAILED]:            'FAILED',
};

const STAGE_INDEX_TO_NAME: Record<number, CnpStage> = {
  0: CnpStage.TASK_ANNOUNCEMENT,
  1: CnpStage.BID_SUBMISSION,
  2: CnpStage.AWARD,
  3: CnpStage.EXECUTION,
  4: CnpStage.DELIVERY,
  5: CnpStage.PAYMENT,
  6: CnpStage.FAILED,
};

function parseArgs(): { requirementId?: string; rpc: string; auditLog?: string } {
  const args = process.argv.slice(2);
  const result: any = { rpc: 'http://localhost:8545' };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--requirement' && args[i + 1]) result.requirementId = args[++i];
    if (args[i] === '--rpc' && args[i + 1]) result.rpc = args[++i];
    if (args[i] === '--audit-log' && args[i + 1]) result.auditLog = args[++i];
  }
  return result;
}

function short(addr: string): string {
  if (!addr || addr === ethers.ZeroAddress) return '(none)';
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

function formatTimestamp(ts: number): string {
  if (!ts) return '(pending)';
  return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function renderTimeline(requirementId: string, events: AuditEvent[]): void {
  const line = '─'.repeat(72);
  console.log(`\nProcurement Timeline — ${requirementId}`);
  console.log(line);

  if (events.length === 0) {
    console.log('  (no events found)');
    console.log(line);
    return;
  }

  for (const event of events) {
    const stageLabel = STAGE_LABELS[event.stage] ?? event.stage;
    const blockInfo = event.blockNumber ? `Block ${event.blockNumber}` : '';
    const timeInfo = event.timestamp ? formatTimestamp(event.timestamp) : '';

    console.log(`\n${blockInfo.padEnd(12)} ${timeInfo}`);
    console.log(`  ► ${stageLabel}`);
    console.log(`    From: ${short(event.participantA)}`);
    console.log(`    To:   ${short(event.participantB)}`);

    if (event.metadata && Object.keys(event.metadata).length > 0) {
      for (const [key, value] of Object.entries(event.metadata)) {
        if (value) console.log(`    ${key}: ${value}`);
      }
    }

    if (event.txHash) {
      console.log(`    tx: ${event.txHash.slice(0, 20)}…`);
    }
  }

  const firstTs = events[0]?.timestamp;
  const lastTs = events[events.length - 1]?.timestamp;
  if (firstTs && lastTs && lastTs > firstTs) {
    const durationSec = lastTs - firstTs;
    console.log(`\n${line}`);
    console.log(`Total duration: ${durationSec}s | Stages recorded: ${events.length}`);
  } else {
    console.log(`\n${line}`);
    console.log(`Stages recorded: ${events.length}`);
  }
}

async function main() {
  const args = parseArgs();

  if (!args.auditLog) {
    console.error('Usage: viewer.ts --audit-log <address> [--requirement <id>] [--rpc <url>]');
    console.error('  The audit-log address is printed by the demo script at startup.');
    process.exit(1);
  }

  const provider = new ethers.JsonRpcProvider(args.rpc);
  const auditLog = new ethers.Contract(args.auditLog, AUDIT_LOG_ABI, provider);

  if (args.requirementId) {
    // Single requirement view
    const reqBytes32 = ethers.encodeBytes32String(args.requirementId.slice(0, 31));
    const entries = await auditLog.getEntries(reqBytes32);
    const events: AuditEvent[] = entries.map((e: any) => ({
      requirementId: args.requirementId!,
      stage: STAGE_INDEX_TO_NAME[Number(e.stage)] ?? CnpStage.FAILED,
      participantA: e.participantA,
      participantB: e.participantB,
      conversationId: safeDecodeBytes32(e.conversationId),
      metadata: safeParseJson(e.metadataJson),
      blockNumber: Number(e.blockNumber),
      timestamp: Number(e.timestamp),
    }));
    renderTimeline(args.requirementId, events);
  } else {
    // Show all requirements
    const reqIds: string[] = await auditLog.getAllRequirementIds();
    if (reqIds.length === 0) {
      console.log('No procurement cycles recorded yet.');
      return;
    }
    for (const reqIdBytes of reqIds) {
      const requirementId = safeDecodeBytes32(reqIdBytes);
      const entries = await auditLog.getEntries(reqIdBytes);
      const events: AuditEvent[] = entries.map((e: any) => ({
        requirementId,
        stage: STAGE_INDEX_TO_NAME[Number(e.stage)] ?? CnpStage.FAILED,
        participantA: e.participantA,
        participantB: e.participantB,
        conversationId: safeDecodeBytes32(e.conversationId),
        metadata: safeParseJson(e.metadataJson),
        blockNumber: Number(e.blockNumber),
        timestamp: Number(e.timestamp),
      }));
      renderTimeline(requirementId, events);
    }
  }
}

function safeDecodeBytes32(value: string): string {
  try { return ethers.decodeBytes32String(value); } catch { return value; }
}

function safeParseJson(value: string): Record<string, string> {
  try { return JSON.parse(value); } catch { return { raw: value }; }
}

main().catch(err => {
  console.error('Viewer error:', err.message);
  process.exit(1);
});
