import {
  TaskAnnouncementMessage,
  ProposalMessage,
  AwardMessage,
  RejectionMessage,
  DeliveryReportMessage,
} from '../cnp/messages';

/**
 * ProducerAdapter — Black River Phase 3 Integration Interface
 *
 * This interface defines the contract that every drone service provider
 * must implement to participate in the Black River procurement network.
 *
 * In Phase 1, this interface is fulfilled by simulated producers in
 * `packages/simulators`. In Phase 3, consortium partners implement this
 * interface against their real operational systems. The broker never changes.
 *
 * Transport: In Phase 1, calls are in-process TypeScript function invocations.
 * In Phase 3, each method maps to an HTTP endpoint as specified in the
 * Black River Producer API Specification (delivered at Phase 1 completion).
 *
 * Identity: Each producer is identified by a stable `producerId`. In Phase 1
 * this is a human-readable string (e.g. "alpha-drone-co"). In Phase 3 it
 * will be the producer's registered wallet address on the Tempo network.
 *
 * Past Performance Score: In Phase 1 and 2, the `pastPerformanceScore` field
 * in `ProducerCapabilities` is self-reported by the producer. In Phase 3+,
 * this value will be sourced from the Black River on-chain reputation registry.
 * Partners should be aware their declared score will be verified.
 */
export interface ProducerAdapter {
  /**
   * Unique, stable identifier for this producer.
   * In Phase 3, this will be the producer's registered wallet address.
   */
  readonly producerId: string;

  /**
   * Receive a task announcement from the broker and optionally submit a bid.
   *
   * The producer must return a proposal before the deadline specified in
   * `announcement.payload.deadlineForProposals`, or return null to decline.
   *
   * Returning null is not an error — it means the producer cannot or chooses
   * not to bid on this requirement. The broker will not penalize a producer
   * for declining.
   *
   * @param announcement - The task announcement from the broker
   * @returns A structured proposal, or null to decline
   */
  receiveAnnouncement(announcement: TaskAnnouncementMessage): Promise<ProposalMessage | null>;

  /**
   * Receive an award notification confirming the producer was selected.
   *
   * The producer must acknowledge receipt by resolving the promise. Throwing
   * is treated as a failed acknowledgement — the broker will attempt to re-award
   * to the next-best qualified producer.
   *
   * @param award - Includes the on-chain contract address and escrow transaction hash
   */
  receiveAward(award: AwardMessage): Promise<void>;

  /**
   * Receive a rejection notification.
   *
   * Informational. The producer may use the reason code for internal logging.
   * No response is required — the promise may resolve immediately.
   *
   * @param rejection - Includes the reason code for the rejection
   */
  receiveRejection(rejection: RejectionMessage): Promise<void>;

  /**
   * Report completion of contracted services to the broker.
   *
   * Called by the producer (or the simulation) when services have been
   * rendered and delivery evidence is available. The broker uses this report
   * to trigger on-chain delivery verification and payment release.
   *
   * In Phase 1, simulated producers call this after a configurable delay.
   * In Phase 3, this is triggered by real operational systems (e.g., drone
   * landing confirmation, data upload completion).
   *
   * This method will only be called after `receiveAward` has resolved
   * successfully.
   *
   * @returns A delivery report containing evidence URI and delivered items
   */
  reportDelivery(): Promise<DeliveryReportMessage>;
}
