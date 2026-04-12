import {
  MppClient,
  MppPaymentRequest,
  MppPaymentResponse,
  MppSettlementStatus,
} from '@black-river/core';

interface PaymentRecord {
  request: MppPaymentRequest;
  response: MppPaymentResponse;
  settledAt: string;
}

/**
 * MppClientSimulator — In-process MPP payment simulator for Phase 1.
 *
 * Records all payment requests and immediately settles them (simulated).
 * Uses the real MPP message format. In Phase 2, replaced by a real MPP client
 * that hits the Tempo testnet endpoints.
 *
 * Key design: The actual USDC transfer in Phase 1 is handled by the
 * ProcurementContract.verifyDelivery() call in the ChainAdapter. The MppClient
 * layer in Phase 1 is the authorization wrapper — it ensures the broker's
 * payment code path is correct before Phase 2 connects it to real MPP endpoints.
 */
export class MppClientSimulator implements MppClient {
  private payments = new Map<string, PaymentRecord>();

  async initiatePayment(request: MppPaymentRequest): Promise<MppPaymentResponse> {
    const settledAt = new Date().toISOString();
    const txHash = `0xsim${request.paymentId.replace(/-/g, '').slice(0, 32)}`;

    const response: MppPaymentResponse = {
      paymentId: request.paymentId,
      status: 'SETTLED',
      txHash,
      settledAt,
    };

    this.payments.set(request.paymentId, {
      request,
      response,
      settledAt,
    });

    return response;
  }

  async verifySettlement(paymentId: string): Promise<MppSettlementStatus> {
    const record = this.payments.get(paymentId);
    if (!record) {
      return { paymentId, settled: false };
    }

    return {
      paymentId,
      settled: true,
      txHash: record.response.txHash,
      blockNumber: Math.floor(Math.random() * 1000) + 1,
      settledAt: record.settledAt,
    };
  }

  /** For test inspection */
  getPaymentRecord(paymentId: string): PaymentRecord | undefined {
    return this.payments.get(paymentId);
  }

  getAllPayments(): PaymentRecord[] {
    return Array.from(this.payments.values());
  }
}
