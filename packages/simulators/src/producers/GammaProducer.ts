import { BaseProducerSimulator } from './BaseProducerSimulator';

/**
 * GammaProducer — Premium price, fastest mobilization, highest past performance.
 * Wins only on quality-heavy evaluation criteria.
 *
 * Represents a national enterprise provider with premium capabilities
 * and rapid-response SLA.
 */
export class GammaProducer extends BaseProducerSimulator {
  constructor(walletAddress: string, deliveryDelayMs = 200) {
    super({
      producerId: 'gamma-precision-air',
      walletAddress,
      priceUsdc: '490.00',
      mobilizationTimeMinutes: 15,
      pastPerformanceScore: 0.95,
      droneModels: ['Skydio X10', 'DJI Matrice 350 RTK', 'Autel EVO Max 4T'],
      sensorTypes: ['CAMERA', 'RGB', 'THERMAL', 'LIDAR', 'MULTISPECTRAL'],
      maxFlightTimeMinutes: 70,
      certificationsHeld: ['FAA Part 107', 'ISO 9001', 'ISO 14001', 'AUVSI Trusted Operator', 'DHS SAFETY Act'],
      deliveryDelayMs,
    });
  }
}
