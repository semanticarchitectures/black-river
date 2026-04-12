import { CnpStage } from './stages';

// ─── Supporting domain types ───────────────────────────────────────────────

export interface GeoCoordinate {
  lat: number;
  lng: number;
  radiusMeters: number;
}

export interface PriceLineItem {
  description: string;
  amountUsdc: string;
}

export interface ProposalPrice {
  totalUsdc: string; // Decimal string, e.g. "420.00"
  breakdown: PriceLineItem[];
}

export interface AvailabilityWindow {
  startAt: string;                  // ISO 8601
  endAt: string;                    // ISO 8601
  mobilizationTimeMinutes: number;
}

export interface ProducerCapabilities {
  droneModels: string[];
  maxFlightTimeMinutes: number;
  sensorTypes: string[];
  /**
   * Self-reported in Phase 1/2. Sourced from on-chain reputation registry in Phase 3+.
   * Range 0.0–1.0.
   */
  pastPerformanceScore: number;
  certificationsHeld: string[];
}

export interface Deliverable {
  type: 'VIDEO' | 'PHOTO_SET' | 'THERMAL_MAP' | 'REPORT';
  description: string;
}

export interface DeliveredItem {
  deliverableType: string;
  uri: string; // IPFS hash or local path in simulation
}

// ─── Service Requirement ───────────────────────────────────────────────────

export interface ServiceRequirement {
  requirementId: string;
  serviceType: 'DRONE_SURVEILLANCE';
  location: GeoCoordinate;
  locationDescription: string;
  durationHours: number;
  coverageFrequencyMinutes: number;
  startNotBefore: string; // ISO 8601
  startNotAfter: string;  // ISO 8601
  budgetCeilingUsdc: string; // Decimal string
  deliverables: Deliverable[];
}

// ─── CNP Message Envelopes ─────────────────────────────────────────────────

export interface CnpMessage<P extends CnpPayload = CnpPayload> {
  messageId: string;       // UUID v4
  conversationId: string;  // Groups all messages in a single procurement cycle
  stage: CnpStage;
  senderId: string;        // DID or wallet address
  recipientId: string;
  timestamp: string;       // ISO 8601
  payload: P;
}

// ─── Payload types ─────────────────────────────────────────────────────────

export interface TaskAnnouncementPayload {
  type: 'TASK_ANNOUNCEMENT';
  requirement: ServiceRequirement;
  deadlineForProposals: string; // ISO 8601
  evaluationCriteria: {
    priceWeight: number;
    availabilityWeight: number;
    pastPerformanceWeight: number;
    minimumPastPerformanceScore?: number;
  };
}

export interface ProposalPayload {
  type: 'PROPOSAL';
  requirementId: string;
  proposalId: string;
  producerId: string;
  producerAddress: string; // ETH wallet address for on-chain award and payment
  price: ProposalPrice;
  availability: AvailabilityWindow;
  capabilities: ProducerCapabilities;
  proposalExpiresAt: string; // ISO 8601
}

export interface AwardPayload {
  type: 'AWARD';
  requirementId: string;
  proposalId: string;
  producerId: string;
  contractAddress: string;
  escrowTxHash: string;
  executionDeadline: string; // ISO 8601
}

export interface RejectionPayload {
  type: 'REJECTION';
  requirementId: string;
  proposalId: string;
  reason: 'PRICE_EXCEEDED_BUDGET' | 'AVAILABILITY_MISMATCH' | 'OUTSCORED' | 'NO_AWARD';
}

export interface DeliveryReportPayload {
  type: 'DELIVERY_REPORT';
  requirementId: string;
  proposalId: string;
  producerId: string;
  deliveryTimestamp: string;
  evidenceUri: string;
  deliverables: DeliveredItem[];
}

export interface DeliveryVerificationPayload {
  type: 'DELIVERY_VERIFICATION';
  requirementId: string;
  accepted: boolean;
  rejectionReason?: string;
  paymentTxHash?: string;
}

// Discriminated union of all CNP payload types
export type CnpPayload =
  | TaskAnnouncementPayload
  | ProposalPayload
  | AwardPayload
  | RejectionPayload
  | DeliveryReportPayload
  | DeliveryVerificationPayload;

// Convenience typed message aliases
export type TaskAnnouncementMessage = CnpMessage<TaskAnnouncementPayload>;
export type ProposalMessage         = CnpMessage<ProposalPayload>;
export type AwardMessage            = CnpMessage<AwardPayload>;
export type RejectionMessage        = CnpMessage<RejectionPayload>;
export type DeliveryReportMessage   = CnpMessage<DeliveryReportPayload>;
export type DeliveryVerificationMessage = CnpMessage<DeliveryVerificationPayload>;
