import { expect } from 'chai';
import { ethers } from 'hardhat';
import { AuditLog } from '../typechain-types';

describe('AuditLog', () => {
  let auditLog: AuditLog;
  let broker: any, other: any, consumerAddr: any, producerAddr: any;

  const reqId = ethers.encodeBytes32String('REQ-0001');
  const convId = ethers.encodeBytes32String('CONV-0001');
  const CnpStage = { TASK_ANNOUNCEMENT: 0, BID_SUBMISSION: 1, AWARD: 2 };

  beforeEach(async () => {
    [broker, other, consumerAddr, producerAddr] = await ethers.getSigners();
    const factory = await ethers.getContractFactory('AuditLog');
    auditLog = (await factory.deploy(broker.address)) as AuditLog;
  });

  it('stores broker address', async () => {
    expect(await auditLog.broker()).to.equal(broker.address);
  });

  describe('recordEntry', () => {
    it('broker can record an entry', async () => {
      await expect(
        auditLog.recordEntry(
          reqId,
          CnpStage.TASK_ANNOUNCEMENT,
          consumerAddr.address,
          broker.address,
          convId,
          '{"producers":3}'
        )
      ).to.emit(auditLog, 'ProcurementStageRecorded')
        .withArgs(
          reqId,
          CnpStage.TASK_ANNOUNCEMENT,
          consumerAddr.address,
          broker.address,
          convId,
          '{"producers":3}',
          (v: any) => typeof v === 'bigint',
          (v: any) => typeof v === 'bigint'
        );
    });

    it('non-broker cannot record an entry', async () => {
      await expect(
        auditLog.connect(other).recordEntry(
          reqId,
          CnpStage.TASK_ANNOUNCEMENT,
          consumerAddr.address,
          broker.address,
          convId,
          '{}'
        )
      ).to.be.revertedWithCustomError(auditLog, 'Unauthorized');
    });

    it('records multiple entries for the same requirement', async () => {
      await auditLog.recordEntry(reqId, CnpStage.TASK_ANNOUNCEMENT, consumerAddr.address, broker.address, convId, '{}');
      await auditLog.recordEntry(reqId, CnpStage.BID_SUBMISSION, consumerAddr.address, broker.address, convId, '{}');
      await auditLog.recordEntry(reqId, CnpStage.AWARD, consumerAddr.address, producerAddr.address, convId, '{}');

      expect(await auditLog.getEntryCount(reqId)).to.equal(3);
    });
  });

  describe('getEntries', () => {
    it('returns entries in insertion order', async () => {
      await auditLog.recordEntry(reqId, CnpStage.TASK_ANNOUNCEMENT, consumerAddr.address, broker.address, convId, '{"n":1}');
      await auditLog.recordEntry(reqId, CnpStage.BID_SUBMISSION, consumerAddr.address, broker.address, convId, '{"n":2}');

      const entries = await auditLog.getEntries(reqId);
      expect(entries.length).to.equal(2);
      expect(entries[0].stage).to.equal(CnpStage.TASK_ANNOUNCEMENT);
      expect(entries[1].stage).to.equal(CnpStage.BID_SUBMISSION);
      expect(entries[0].metadataJson).to.equal('{"n":1}');
    });

    it('returns empty array for unknown requirementId', async () => {
      const unknown = ethers.encodeBytes32String('UNKNOWN');
      const entries = await auditLog.getEntries(unknown);
      expect(entries.length).to.equal(0);
    });
  });

  describe('getAllRequirementIds', () => {
    it('tracks requirement ids without duplicates', async () => {
      const reqId2 = ethers.encodeBytes32String('REQ-0002');
      await auditLog.recordEntry(reqId, CnpStage.TASK_ANNOUNCEMENT, consumerAddr.address, broker.address, convId, '{}');
      await auditLog.recordEntry(reqId, CnpStage.BID_SUBMISSION, consumerAddr.address, broker.address, convId, '{}');
      await auditLog.recordEntry(reqId2, CnpStage.TASK_ANNOUNCEMENT, consumerAddr.address, broker.address, convId, '{}');

      const ids = await auditLog.getAllRequirementIds();
      expect(ids.length).to.equal(2);
      expect(ids).to.include(reqId);
      expect(ids).to.include(reqId2);
    });
  });
});
