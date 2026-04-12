export enum CnpStage {
  TASK_ANNOUNCEMENT = 'TASK_ANNOUNCEMENT',
  BID_SUBMISSION    = 'BID_SUBMISSION',
  AWARD             = 'AWARD',
  EXECUTION         = 'EXECUTION',
  DELIVERY          = 'DELIVERY',
  PAYMENT           = 'PAYMENT',
  FAILED            = 'FAILED',
}

// Numeric mapping for on-chain storage (Solidity enum values)
export const CnpStageIndex: Record<CnpStage, number> = {
  [CnpStage.TASK_ANNOUNCEMENT]: 0,
  [CnpStage.BID_SUBMISSION]:    1,
  [CnpStage.AWARD]:             2,
  [CnpStage.EXECUTION]:         3,
  [CnpStage.DELIVERY]:          4,
  [CnpStage.PAYMENT]:           5,
  [CnpStage.FAILED]:            6,
};

export const CnpStageFromIndex: Record<number, CnpStage> = Object.fromEntries(
  Object.entries(CnpStageIndex).map(([stage, idx]) => [idx, stage as CnpStage])
);

// Valid forward transitions
export const VALID_TRANSITIONS: Partial<Record<CnpStage, CnpStage[]>> = {
  [CnpStage.TASK_ANNOUNCEMENT]: [CnpStage.BID_SUBMISSION, CnpStage.FAILED],
  [CnpStage.BID_SUBMISSION]:    [CnpStage.AWARD, CnpStage.FAILED],
  [CnpStage.AWARD]:             [CnpStage.EXECUTION, CnpStage.FAILED],
  [CnpStage.EXECUTION]:         [CnpStage.DELIVERY, CnpStage.FAILED],
  [CnpStage.DELIVERY]:          [CnpStage.PAYMENT, CnpStage.FAILED],
};

export function isValidTransition(from: CnpStage, to: CnpStage): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}
