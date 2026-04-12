import {
  ConsumerAdapter,
  ServiceRequirement,
  AwardPayload,
  DeliveryVerificationPayload,
} from '@black-river/core';

export interface ConsumerScenario {
  consumerId: string;
  consumerAddress: string;
  requirement: ServiceRequirement;
}

/**
 * ConsumerSimulator — Scriptable consumer agent for Phase 1/2.
 *
 * Posts a fixed service requirement and auto-approves the award.
 * Designed to be replaced by the consumer-facing web UI in Phase 4
 * without any changes to the broker.
 */
export class ConsumerSimulator implements ConsumerAdapter {
  public readonly consumerId: string;
  public readonly consumerAddress: string;
  private readonly scenario: ConsumerScenario;

  public lastAward: AwardPayload | null = null;
  public lastVerification: DeliveryVerificationPayload | null = null;

  constructor(scenario: ConsumerScenario) {
    this.scenario = scenario;
    this.consumerId = scenario.consumerId;
    this.consumerAddress = scenario.consumerAddress;
  }

  async submitRequirement(): Promise<ServiceRequirement> {
    return this.scenario.requirement;
  }

  async notifyAward(award: AwardPayload): Promise<{ approved: boolean }> {
    this.lastAward = award;
    // Simulator auto-approves all awards
    return { approved: true };
  }

  async notifyDeliveryOutcome(verification: DeliveryVerificationPayload): Promise<void> {
    this.lastVerification = verification;
  }
}

// ─── Pre-built scenarios ──────────────────────────────────────────────────────

export function constructionSiteScenario(consumerAddress: string): ConsumerScenario {
  return {
    consumerId: 'vermont-realty-group',
    consumerAddress,
    requirement: {
      requirementId: `REQ-${Date.now().toString(36).toUpperCase()}`,
      serviceType: 'DRONE_SURVEILLANCE',
      location: {
        lat: 44.4759,
        lng: -73.2121,
        radiusMeters: 300,
      },
      locationDescription: '1 Main Street Construction Site, Burlington, VT 05401',
      durationHours: 8,
      coverageFrequencyMinutes: 30,
      startNotBefore: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      startNotAfter: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      budgetCeilingUsdc: '500.00',
      deliverables: [
        { type: 'VIDEO', description: 'HD video of full site perimeter, 4K resolution' },
        { type: 'PHOTO_SET', description: 'Aerial photo set every 30 minutes, minimum 20 photos' },
      ],
    },
  };
}
