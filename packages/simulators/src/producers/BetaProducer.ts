import { BaseProducerSimulator } from './BaseProducerSimulator';

/**
 * BetaProducer — Mid-price, fast mobilization, high past performance.
 * Wins on balanced evaluation criteria. The expected winner in the standard demo.
 *
 * Represents an established regional provider with strong track record.
 */
export class BetaProducer extends BaseProducerSimulator {
  constructor(walletAddress: string, deliveryDelayMs = 200) {
    super({
      producerId: 'beta-aerial-services',
      walletAddress,
      priceUsdc: '420.00',
      mobilizationTimeMinutes: 30,
      pastPerformanceScore: 0.91,
      droneModels: ['DJI Matrice 300 RTK', 'DJI Matrice 350 RTK'],
      sensorTypes: ['CAMERA', 'RGB', 'THERMAL', 'LIDAR'],
      maxFlightTimeMinutes: 55,
      certificationsHeld: ['FAA Part 107', 'ISO 9001', 'AUVSI Trusted Operator'],
      deliveryDelayMs,
    });
  }
}
