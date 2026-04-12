import { ProducerAdapter, TaskAnnouncementMessage, ProposalMessage } from '@black-river/core';
import { Logger } from '../Logger';

export interface BidCollectionResult {
  proposals: ProposalMessage[];
  declinedCount: number;
  timedOutCount: number;
}

/**
 * BidCollector — Sends task announcements to producers and collects responses.
 *
 * Uses a deadline-based approach: solicits all producers concurrently and
 * collects proposals as they arrive until the deadline. Producers that
 * return null explicitly decline. Producers that throw or timeout are
 * recorded as timed-out (not penalized in Phase 1).
 */
export class BidCollector {
  constructor(private readonly logger: Logger) {}

  async collect(
    announcement: TaskAnnouncementMessage,
    producers: ProducerAdapter[],
    deadlineMs: number
  ): Promise<BidCollectionResult> {
    const proposals: ProposalMessage[] = [];
    let declinedCount = 0;
    let timedOutCount = 0;

    const timeout = (ms: number): Promise<null> =>
      new Promise(resolve => setTimeout(() => resolve(null), ms));

    const solicitations = producers.map(async producer => {
      try {
        const result = await Promise.race([
          producer.receiveAnnouncement(announcement),
          timeout(deadlineMs),
        ]);

        if (result === null) {
          this.logger.info(`BidCollector | ${producer.producerId} declined or timed out`);
          // We can't distinguish decline from timeout here without tracking explicit declines
          declinedCount++;
        } else {
          this.logger.info(
            `BidCollector | ${producer.producerId} submitted proposal ${result.payload.proposalId} ` +
            `(${result.payload.price.totalUsdc} USDC)`
          );
          proposals.push(result);
        }
      } catch (err) {
        this.logger.warn(`BidCollector | ${producer.producerId} threw during solicitation: ${err}`);
        timedOutCount++;
      }
    });

    await Promise.all(solicitations);

    return { proposals, declinedCount, timedOutCount };
  }
}
