import { ServiceRequirement } from '../cnp/messages';
import { AwardPayload, DeliveryVerificationPayload } from '../cnp/messages';

/**
 * ConsumerAdapter — Black River Consumer Integration Interface
 *
 * In Phase 1/2, fulfilled by ConsumerSimulator (scripts a fixed scenario).
 * In Phase 4, fulfilled by the consumer-facing web UI.
 * The broker never changes between phases.
 */
export interface ConsumerAdapter {
  readonly consumerId: string;
  readonly consumerAddress: string; // Wallet address for escrow

  /**
   * Submit a service requirement to the broker.
   * @returns The structured requirement to be posted as a CNP announcement
   */
  submitRequirement(): Promise<ServiceRequirement>;

  /**
   * Notify the consumer that a contract was awarded.
   * The consumer must approve the escrow deposit at this point.
   */
  notifyAward(award: AwardPayload): Promise<{ approved: boolean }>;

  /**
   * Notify the consumer of final delivery outcome.
   */
  notifyDeliveryOutcome(verification: DeliveryVerificationPayload): Promise<void>;
}
