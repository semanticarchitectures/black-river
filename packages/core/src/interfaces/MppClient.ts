/**
 * MppClient — Black River MPP Payment Interface
 *
 * Implements the MPP "Payment" HTTP authentication scheme used on the
 * Tempo network. Carries payment authorization alongside service requests.
 *
 * TIP-20 memo fields are used to correlate payments with procurement contracts.
 *
 * In Phase 1, fulfilled by MppClientSimulator which records payment requests
 * in memory and settles against MockUSDC on the local Hardhat chain.
 * In Phase 2+, fulfilled by a real MPP client against Tempo testnet.
 *
 * Message formats follow the MPP specification in both phases.
 */
export interface MppClient {
  /**
   * Initiate a payment using the MPP "Payment" authentication scheme.
   * Returns the payment token for inclusion in subsequent broker requests.
   */
  initiatePayment(request: MppPaymentRequest): Promise<MppPaymentResponse>;

  /**
   * Verify that a previously initiated payment has settled on-chain.
   */
  verifySettlement(paymentId: string): Promise<MppSettlementStatus>;
}

export interface MppPaymentRequest {
  paymentId: string;        // Correlation ID (matches CNP conversationId)
  amountUsdc: string;       // Decimal string, e.g. "420.00"
  recipientAddress: string; // Producer wallet address
  memoContractId: string;   // TIP-20 memo: procurement contract address
  memoInvoiceId: string;    // TIP-20 memo: invoice reference (CNP requirementId)
}

export interface MppPaymentResponse {
  paymentId: string;
  status: 'INITIATED' | 'PENDING' | 'SETTLED' | 'FAILED';
  txHash?: string;
  settledAt?: string; // ISO 8601
}

export interface MppSettlementStatus {
  paymentId: string;
  settled: boolean;
  txHash?: string;
  blockNumber?: number;
  settledAt?: string; // ISO 8601
}
