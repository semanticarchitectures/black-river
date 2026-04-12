import { CnpStage } from '../cnp/stages';

export interface AuditEvent {
  requirementId: string;
  stage: CnpStage;
  participantA: string; // Context-dependent: consumer, producer, or broker address
  participantB: string;
  conversationId: string;
  metadata: Record<string, string>; // Stage-specific structured data
  txHash?: string;
  blockNumber?: number;
  timestamp?: number; // Unix seconds
}

export interface ProcurementContractState {
  requirementId: string;
  consumer: string;
  broker: string;
  awardedProducer: string;
  escrowAmount: string; // Decimal USDC string
  currentStage: CnpStage;
  createdAt: number;
}

export interface DeployedContracts {
  auditLogAddress: string;
  usdcAddress: string;
}

/**
 * ChainAdapter — Black River Blockchain Integration Interface
 *
 * This interface abstracts all blockchain interactions. The broker interacts
 * exclusively through this interface, enabling the Hardhat → Tempo swap in
 * Phase 2 without any changes to broker logic.
 *
 * In Phase 1, fulfilled by HardhatChainAdapter (packages/contracts).
 * In Phase 2, fulfilled by TempoChainAdapter with identical interface.
 */
export interface ChainAdapter {
  /**
   * Deploy a new ProcurementContract for a single CNP cycle.
   * @returns The deployed contract address and transaction hash
   */
  createProcurementContract(
    requirementId: string,
    consumerAddress: string,
    budgetUsdc: string
  ): Promise<{ contractAddress: string; txHash: string }>;

  /**
   * Advance the on-chain ProcurementContract to the next CNP stage.
   * The contract enforces valid transitions and writes atomically to the AuditLog.
   *
   * toStage must be one of: BID_SUBMISSION, AWARD, EXECUTION, DELIVERY.
   * PAYMENT is handled by verifyAndRelease. FAILED is handled by failContract.
   *
   * @param producerAddress Required when toStage === AWARD; ignored otherwise.
   */
  transitionContract(
    contractAddress: string,
    toStage: CnpStage,
    conversationId: string,
    metadata: Record<string, string>,
    producerAddress?: string
  ): Promise<{ txHash: string }>;

  /**
   * Deposit USDC into the procurement contract escrow.
   * Called after award decision, before execution begins.
   */
  escrowPayment(
    contractAddress: string,
    amountUsdc: string,
    fromAddress: string
  ): Promise<{ txHash: string }>;

  /**
   * Verify delivery and release escrowed payment to the producer.
   * Triggers the PAYMENT stage transition on-chain.
   */
  verifyAndRelease(
    contractAddress: string,
    producerAddress: string
  ): Promise<{ txHash: string }>;

  /**
   * Mark a procurement contract as failed and return escrow to consumer.
   */
  failContract(
    contractAddress: string,
    reason: string
  ): Promise<{ txHash: string }>;

  /**
   * Emit an audit event to the AuditLog contract.
   * Used for broker-side events not tied to contract stage transitions
   * (e.g., bid collection summary, evaluation rationale).
   */
  emitAuditEvent(event: Omit<AuditEvent, 'txHash' | 'blockNumber' | 'timestamp'>): Promise<{
    txHash: string;
    blockNumber: number;
    timestamp: number;
  }>;

  /**
   * Read current state of a procurement contract.
   */
  getContractState(contractAddress: string): Promise<ProcurementContractState>;

  /**
   * Query audit events, optionally filtered by requirementId.
   */
  getAuditEvents(requirementId?: string): Promise<AuditEvent[]>;

  /**
   * The wallet address of the broker signer on this chain.
   */
  getBrokerAddress(): string;

  /**
   * Addresses of the shared infrastructure contracts (AuditLog, USDC).
   */
  getDeployedContracts(): DeployedContracts;
}
