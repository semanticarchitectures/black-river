import { BaseProducerSimulator } from './BaseProducerSimulator';

/**
 * AlphaProducer — Low price, limited availability, good past performance.
 * Wins on price-heavy evaluation criteria.
 *
 * Represents a lean regional operator with competitive rates but
 * a longer mobilization time.
 */
export class AlphaProducer extends BaseProducerSimulator {
  constructor(walletAddress: string, deliveryDelayMs = 200) {
    super({
      producerId: 'alpha-drone-co',
      walletAddress,
      priceUsdc: '380.00',
      mobilizationTimeMinutes: 90,
      pastPerformanceScore: 0.72,
      droneModels: ['DJI Mavic 3 Enterprise'],
      sensorTypes: ['CAMERA', 'RGB'],
      maxFlightTimeMinutes: 45,
      certificationsHeld: ['FAA Part 107'],
      deliveryDelayMs,
    });
  }
}
