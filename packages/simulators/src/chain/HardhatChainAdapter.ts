import { ethers } from 'ethers';
import {
  ChainAdapter,
  AuditEvent,
  ProcurementContractState,
  DeployedContracts,
  CnpStage,
  CnpStageFromIndex,
} from '@black-river/core';

// ABI fragments
const AUDIT_LOG_ABI = [
  'function recordEntry(bytes32 requirementId, uint8 stage, address participantA, address participantB, bytes32 conversationId, string metadataJson) external',
  'function getEntries(bytes32 requirementId) external view returns (tuple(bytes32 requirementId, uint8 stage, address participantA, address participantB, bytes32 conversationId, string metadataJson, uint256 timestamp, uint256 blockNumber)[])',
  'function getAllRequirementIds() external view returns (bytes32[])',
  'event ProcurementStageRecorded(bytes32 indexed requirementId, uint8 indexed stage, address indexed participantA, address participantB, bytes32 conversationId, string metadataJson, uint256 timestamp, uint256 blockNumber)',
];

const PROCUREMENT_ABI = [
  'constructor(bytes32 requirementId, address consumer, address broker, address usdcToken)',
  'function openBidding() external',
  'function award(address producer) external',
  'function depositEscrow(uint256 amount) external',
  'function startExecution() external',
  'function recordDelivery() external',
  'function verifyDelivery() external',
  'function failContract(string reason) external',
  'function currentStage() external view returns (uint8)',
  'function consumer() external view returns (address)',
  'function awardedProducer() external view returns (address)',
  'function escrowAmount() external view returns (uint256)',
  'function createdAt() external view returns (uint256)',
  'function requirementId() external view returns (bytes32)',
  'event PaymentReleased(address indexed to, uint256 amount)',
  'event ContractFailed(string reason, uint256 timestamp)',
];

const USDC_ABI = [
  'function approve(address spender, uint256 amount) external returns (bool)',
  'function transfer(address to, uint256 amount) external returns (bool)',
  'function balanceOf(address account) external view returns (uint256)',
  'function decimals() external view returns (uint8)',
];

export interface HardhatChainAdapterConfig {
  provider: ethers.JsonRpcProvider;
  brokerSigner: ethers.Signer;
  consumerSigner: ethers.Signer;
  brokerAddress: string;
  auditLogAddress: string;
  usdcAddress: string;
  procurementBytecode: string;
}

/**
 * HardhatChainAdapter — Phase 1 implementation of ChainAdapter.
 *
 * ProcurementContract manages stage gating and escrow; emits Solidity events only.
 * AuditLog is written directly by the broker signer after each transition.
 *
 * In Phase 2, replaced by TempoChainAdapter — no broker code changes required.
 */
export class HardhatChainAdapter implements ChainAdapter {
  private auditLog: ethers.Contract;
  private usdc: ethers.Contract;
  private deployedContracts: DeployedContracts;
  private brokerAddress: string;

  constructor(private readonly config: HardhatChainAdapterConfig) {
    this.brokerAddress = config.brokerAddress;
    this.auditLog = new ethers.Contract(config.auditLogAddress, AUDIT_LOG_ABI, config.brokerSigner);
    this.usdc = new ethers.Contract(config.usdcAddress, USDC_ABI, config.consumerSigner);
    this.deployedContracts = {
      auditLogAddress: config.auditLogAddress,
      usdcAddress: config.usdcAddress,
    };
  }

  getBrokerAddress(): string {
    return this.brokerAddress;
  }

  getDeployedContracts(): DeployedContracts {
    return this.deployedContracts;
  }

  async createProcurementContract(
    requirementId: string,
    consumerAddress: string,
    budgetUsdc: string
  ): Promise<{ contractAddress: string; txHash: string }> {
    const factory = new ethers.ContractFactory(
      PROCUREMENT_ABI,
      this.config.procurementBytecode,
      this.config.brokerSigner
    );
    const reqBytes32 = ethers.encodeBytes32String(requirementId.slice(0, 31));
    const contract = await factory.deploy(reqBytes32, consumerAddress, this.brokerAddress, this.config.usdcAddress);
    await contract.waitForDeployment();
    const contractAddress = await contract.getAddress();
    return { contractAddress, txHash: contract.deploymentTransaction()!.hash };
  }

  async transitionContract(
    contractAddress: string,
    toStage: CnpStage,
    conversationId: string,
    metadata: Record<string, string>,
    producerAddress?: string
  ): Promise<{ txHash: string }> {
    const procurement = new ethers.Contract(contractAddress, PROCUREMENT_ABI, this.config.brokerSigner);

    // Advance the contract state machine
    let tx: any;
    switch (toStage) {
      case CnpStage.BID_SUBMISSION:
        tx = await procurement.openBidding();
        break;
      case CnpStage.AWARD:
        if (!producerAddress) throw new Error('transitionContract to AWARD requires producerAddress');
        tx = await procurement.award(producerAddress);
        break;
      case CnpStage.EXECUTION:
        tx = await procurement.startExecution();
        break;
      case CnpStage.DELIVERY:
        tx = await procurement.recordDelivery();
        break;
      default:
        throw new Error(`transitionContract: unsupported stage ${toStage}`);
    }
    const receipt = await tx.wait();

    // Write to AuditLog directly (broker EOA is the authorized writer)
    const reqId = await procurement.requirementId();
    const convBytes32 = ethers.encodeBytes32String(conversationId.slice(0, 31));
    const stageIndex = this.stageToIndex(toStage);
    const participantA = this.toAddress(producerAddress ?? contractAddress);
    const participantB = this.toAddress(this.brokerAddress);
    const metaJson = JSON.stringify({ ...metadata, contractAddress });

    const auditTx = await this.auditLog.recordEntry(
      reqId,
      stageIndex,
      participantA,
      participantB,
      convBytes32,
      metaJson
    );
    await auditTx.wait();

    return { txHash: receipt.hash };
  }

  async escrowPayment(
    contractAddress: string,
    amountUsdc: string,
    fromAddress: string
  ): Promise<{ txHash: string }> {
    const amount = this.parseUsdc(amountUsdc);
    const procurement = new ethers.Contract(contractAddress, PROCUREMENT_ABI, this.config.consumerSigner);
    const approveTx = await this.usdc.approve(contractAddress, amount);
    await approveTx.wait();
    const depositTx = await procurement.depositEscrow(amount);
    const receipt = await depositTx.wait();
    return { txHash: receipt.hash };
  }

  async verifyAndRelease(
    contractAddress: string,
    producerAddress: string
  ): Promise<{ txHash: string }> {
    const procurement = new ethers.Contract(contractAddress, PROCUREMENT_ABI, this.config.brokerSigner);
    const tx = await procurement.verifyDelivery();
    const receipt = await tx.wait();
    return { txHash: receipt.hash };
  }

  async failContract(contractAddress: string, reason: string): Promise<{ txHash: string }> {
    const procurement = new ethers.Contract(contractAddress, PROCUREMENT_ABI, this.config.brokerSigner);
    const tx = await procurement.failContract(reason);
    const receipt = await tx.wait();
    return { txHash: receipt.hash };
  }

  async emitAuditEvent(
    event: Omit<AuditEvent, 'txHash' | 'blockNumber' | 'timestamp'>
  ): Promise<{ txHash: string; blockNumber: number; timestamp: number }> {
    const reqBytes32 = ethers.encodeBytes32String(event.requirementId.slice(0, 31));
    const convBytes32 = ethers.encodeBytes32String(event.conversationId.slice(0, 31));
    const tx = await this.auditLog.recordEntry(
      reqBytes32,
      this.stageToIndex(event.stage),
      this.toAddress(event.participantA),
      this.toAddress(event.participantB),
      convBytes32,
      JSON.stringify(event.metadata)
    );
    const receipt = await tx.wait();
    return { txHash: receipt.hash, blockNumber: Number(receipt.blockNumber), timestamp: Math.floor(Date.now() / 1000) };
  }

  async getContractState(contractAddress: string): Promise<ProcurementContractState> {
    const procurement = new ethers.Contract(contractAddress, PROCUREMENT_ABI, this.config.provider);
    const [stageIdx, consumer, awardedProducer, escrowAmount, createdAt, reqId] = await Promise.all([
      procurement.currentStage(),
      procurement.consumer(),
      procurement.awardedProducer(),
      procurement.escrowAmount(),
      procurement.createdAt(),
      procurement.requirementId(),
    ]);
    return {
      requirementId: ethers.decodeBytes32String(reqId),
      consumer,
      broker: this.brokerAddress,
      awardedProducer,
      escrowAmount: this.formatUsdc(escrowAmount),
      currentStage: CnpStageFromIndex[Number(stageIdx)] ?? CnpStage.FAILED,
      createdAt: Number(createdAt),
    };
  }

  async getAuditEvents(requirementId?: string): Promise<AuditEvent[]> {
    if (requirementId) {
      const reqBytes32 = ethers.encodeBytes32String(requirementId.slice(0, 31));
      const entries = await this.auditLog.getEntries(reqBytes32);
      return entries.map((e: any) => this.parseEntry(e, requirementId));
    }
    const filter = this.auditLog.filters.ProcurementStageRecorded();
    const logs = await this.auditLog.queryFilter(filter);
    return logs.map((log: any) => {
      const parsed = this.auditLog.interface.parseLog(log);
      if (!parsed) return null;
      return {
        requirementId: this.safeDecodeBytes32(parsed.args[0]),
        stage: CnpStageFromIndex[Number(parsed.args[1])] ?? CnpStage.FAILED,
        participantA: parsed.args[2],
        participantB: parsed.args[3],
        conversationId: this.safeDecodeBytes32(parsed.args[4]),
        metadata: this.safeParseJson(parsed.args[5]),
        txHash: log.transactionHash,
        blockNumber: log.blockNumber,
        timestamp: Number(parsed.args[6]),
      };
    }).filter(Boolean) as AuditEvent[];
  }

  // ─── Helpers ─────────────────────────────────────────────────────────

  private stageToIndex(stage: CnpStage): number {
    const map: Record<CnpStage, number> = {
      [CnpStage.TASK_ANNOUNCEMENT]: 0,
      [CnpStage.BID_SUBMISSION]:    1,
      [CnpStage.AWARD]:             2,
      [CnpStage.EXECUTION]:         3,
      [CnpStage.DELIVERY]:          4,
      [CnpStage.PAYMENT]:           5,
      [CnpStage.FAILED]:            6,
    };
    return map[stage] ?? 0;
  }

  private parseUsdc(value: string): bigint {
    return BigInt(Math.round(parseFloat(value) * 1_000_000));
  }

  private formatUsdc(value: bigint): string {
    return (Number(value) / 1_000_000).toFixed(2);
  }

  private toAddress(value: string): string {
    return ethers.isAddress(value) ? value : ethers.ZeroAddress;
  }

  private safeDecodeBytes32(value: string): string {
    try { return ethers.decodeBytes32String(value); } catch { return value; }
  }

  private safeParseJson(value: string): Record<string, string> {
    try { return JSON.parse(value); } catch { return { raw: value }; }
  }

  private parseEntry(entry: any, requirementId: string): AuditEvent {
    return {
      requirementId,
      stage: CnpStageFromIndex[Number(entry.stage)] ?? CnpStage.FAILED,
      participantA: entry.participantA,
      participantB: entry.participantB,
      conversationId: this.safeDecodeBytes32(entry.conversationId),
      metadata: this.safeParseJson(entry.metadataJson),
      blockNumber: Number(entry.blockNumber),
      timestamp: Number(entry.timestamp),
    };
  }
}
