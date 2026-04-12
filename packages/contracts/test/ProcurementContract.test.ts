import { expect } from 'chai';
import { ethers } from 'hardhat';
import { MockUSDC, ProcurementContract } from '../typechain-types';

describe('ProcurementContract', () => {
  let usdc: MockUSDC;
  let procurement: ProcurementContract;
  let broker: any, consumer: any, producer: any, other: any;

  const reqId = ethers.encodeBytes32String('REQ-0001');
  const USDC_AMOUNT = 420n * 10n ** 6n; // 420 USDC

  enum Stage { TASK_ANNOUNCEMENT, BID_SUBMISSION, AWARD, EXECUTION, DELIVERY, PAYMENT, FAILED }

  async function deployFresh() {
    [broker, consumer, producer, other] = await ethers.getSigners();

    const usdcFactory = await ethers.getContractFactory('MockUSDC');
    usdc = (await usdcFactory.deploy()) as MockUSDC;

    const procFactory = await ethers.getContractFactory('ProcurementContract');
    procurement = (await procFactory.deploy(
      reqId,
      consumer.address,
      broker.address,
      await usdc.getAddress()
    )) as ProcurementContract;

    // Fund consumer with USDC
    await usdc.mint(consumer.address, USDC_AMOUNT);
  }

  beforeEach(deployFresh);

  // ─── Happy path ──────────────────────────────────────────────────────

  describe('Happy path — full CNP cycle', () => {
    it('deploys in TASK_ANNOUNCEMENT stage', async () => {
      expect(await procurement.currentStage()).to.equal(Stage.TASK_ANNOUNCEMENT);
      expect(await procurement.requirementId()).to.equal(reqId);
      expect(await procurement.consumer()).to.equal(consumer.address);
      expect(await procurement.broker()).to.equal(broker.address);
    });

    it('transitions TASK_ANNOUNCEMENT → BID_SUBMISSION', async () => {
      await expect(procurement.connect(broker).openBidding())
        .to.emit(procurement, 'StageTransitioned')
        .withArgs(Stage.TASK_ANNOUNCEMENT, Stage.BID_SUBMISSION, (v: any) => true);
      expect(await procurement.currentStage()).to.equal(Stage.BID_SUBMISSION);
    });

    it('transitions BID_SUBMISSION → AWARD and records producer', async () => {
      await procurement.connect(broker).openBidding();
      await expect(procurement.connect(broker).award(producer.address))
        .to.emit(procurement, 'StageTransitioned')
        .withArgs(Stage.BID_SUBMISSION, Stage.AWARD, (v: any) => true);
      expect(await procurement.currentStage()).to.equal(Stage.AWARD);
      expect(await procurement.awardedProducer()).to.equal(producer.address);
    });

    it('accepts escrow deposit in AWARD stage', async () => {
      await procurement.connect(broker).openBidding();
      await procurement.connect(broker).award(producer.address);

      await usdc.connect(consumer).approve(await procurement.getAddress(), USDC_AMOUNT);
      await expect(procurement.connect(consumer).depositEscrow(USDC_AMOUNT))
        .to.emit(procurement, 'EscrowDeposited')
        .withArgs(consumer.address, USDC_AMOUNT);

      expect(await procurement.escrowAmount()).to.equal(USDC_AMOUNT);
      expect(await usdc.balanceOf(await procurement.getAddress())).to.equal(USDC_AMOUNT);
    });

    it('transitions AWARD → EXECUTION after escrow', async () => {
      await procurement.connect(broker).openBidding();
      await procurement.connect(broker).award(producer.address);
      await usdc.connect(consumer).approve(await procurement.getAddress(), USDC_AMOUNT);
      await procurement.connect(consumer).depositEscrow(USDC_AMOUNT);

      await expect(procurement.connect(broker).startExecution())
        .to.emit(procurement, 'StageTransitioned')
        .withArgs(Stage.AWARD, Stage.EXECUTION, (v: any) => true);
    });

    it('transitions EXECUTION → DELIVERY', async () => {
      await procurement.connect(broker).openBidding();
      await procurement.connect(broker).award(producer.address);
      await usdc.connect(consumer).approve(await procurement.getAddress(), USDC_AMOUNT);
      await procurement.connect(consumer).depositEscrow(USDC_AMOUNT);
      await procurement.connect(broker).startExecution();

      await expect(procurement.connect(broker).recordDelivery())
        .to.emit(procurement, 'StageTransitioned')
        .withArgs(Stage.EXECUTION, Stage.DELIVERY, (v: any) => true);
    });

    it('transitions DELIVERY → PAYMENT and releases escrow', async () => {
      await procurement.connect(broker).openBidding();
      await procurement.connect(broker).award(producer.address);
      await usdc.connect(consumer).approve(await procurement.getAddress(), USDC_AMOUNT);
      await procurement.connect(consumer).depositEscrow(USDC_AMOUNT);
      await procurement.connect(broker).startExecution();
      await procurement.connect(broker).recordDelivery();

      const beforeBalance = await usdc.balanceOf(producer.address);

      await expect(procurement.connect(broker).verifyDelivery())
        .to.emit(procurement, 'PaymentReleased')
        .withArgs(producer.address, USDC_AMOUNT);

      expect(await procurement.currentStage()).to.equal(Stage.PAYMENT);
      expect(await usdc.balanceOf(producer.address)).to.equal(beforeBalance + USDC_AMOUNT);
      expect(await procurement.escrowAmount()).to.equal(0);
    });
  });

  // ─── Invalid transitions ─────────────────────────────────────────────

  describe('Invalid stage transitions', () => {
    it('cannot skip from TASK_ANNOUNCEMENT to AWARD', async () => {
      await expect(procurement.connect(broker).award(producer.address))
        .to.be.revertedWithCustomError(procurement, 'InvalidStageTransition');
    });

    it('cannot call openBidding twice', async () => {
      await procurement.connect(broker).openBidding();
      await expect(procurement.connect(broker).openBidding())
        .to.be.revertedWithCustomError(procurement, 'InvalidStageTransition');
    });

    it('cannot deposit escrow before AWARD stage', async () => {
      await usdc.connect(consumer).approve(await procurement.getAddress(), USDC_AMOUNT);
      await expect(procurement.connect(consumer).depositEscrow(USDC_AMOUNT))
        .to.be.revertedWithCustomError(procurement, 'InvalidStageTransition');
    });

    it('cannot deposit escrow twice', async () => {
      await procurement.connect(broker).openBidding();
      await procurement.connect(broker).award(producer.address);
      await usdc.connect(consumer).approve(await procurement.getAddress(), USDC_AMOUNT * 2n);
      await procurement.connect(consumer).depositEscrow(USDC_AMOUNT);
      await expect(procurement.connect(consumer).depositEscrow(USDC_AMOUNT))
        .to.be.revertedWithCustomError(procurement, 'EscrowAlreadyDeposited');
    });

    it('cannot start execution without escrow', async () => {
      await procurement.connect(broker).openBidding();
      await procurement.connect(broker).award(producer.address);
      await expect(procurement.connect(broker).startExecution())
        .to.be.revertedWithCustomError(procurement, 'EscrowNotDeposited');
    });

    it('cannot verify delivery when not in DELIVERY stage', async () => {
      await procurement.connect(broker).openBidding();
      await expect(procurement.connect(broker).verifyDelivery())
        .to.be.revertedWithCustomError(procurement, 'NotInDeliveryStage');
    });
  });

  // ─── Authorization ───────────────────────────────────────────────────

  describe('Authorization', () => {
    it('non-broker cannot open bidding', async () => {
      await expect(procurement.connect(other).openBidding())
        .to.be.revertedWithCustomError(procurement, 'Unauthorized');
    });

    it('non-broker cannot call award', async () => {
      await procurement.connect(broker).openBidding();
      await expect(procurement.connect(other).award(producer.address))
        .to.be.revertedWithCustomError(procurement, 'Unauthorized');
    });

    it('non-broker cannot fail the contract', async () => {
      await expect(procurement.connect(other).failContract('no reason'))
        .to.be.revertedWithCustomError(procurement, 'Unauthorized');
    });
  });

  // ─── Failure path ────────────────────────────────────────────────────

  describe('Failure path', () => {
    it('failContract during execution returns escrow and emits event', async () => {
      await procurement.connect(broker).openBidding();
      await procurement.connect(broker).award(producer.address);
      await usdc.connect(consumer).approve(await procurement.getAddress(), USDC_AMOUNT);
      await procurement.connect(consumer).depositEscrow(USDC_AMOUNT);
      await procurement.connect(broker).startExecution();

      const beforeBalance = await usdc.balanceOf(consumer.address);

      await expect(procurement.connect(broker).failContract('DELIVERY_TIMEOUT'))
        .to.emit(procurement, 'ContractFailed')
        .withArgs('DELIVERY_TIMEOUT', (v: any) => true);

      expect(await procurement.currentStage()).to.equal(Stage.FAILED);
      expect(await usdc.balanceOf(consumer.address)).to.equal(beforeBalance + USDC_AMOUNT);
    });

    it('failContract with no escrow does not revert', async () => {
      await expect(procurement.connect(broker).failContract('NO_BIDS'))
        .to.emit(procurement, 'ContractFailed');
      expect(await procurement.currentStage()).to.equal(Stage.FAILED);
    });

    it('cannot fail an already-failed contract', async () => {
      await procurement.connect(broker).failContract('NO_BIDS');
      await expect(procurement.connect(broker).failContract('again'))
        .to.be.revertedWithCustomError(procurement, 'AlreadyFailed');
    });

    it('cannot open bidding on a failed contract', async () => {
      await procurement.connect(broker).failContract('NO_BIDS');
      await expect(procurement.connect(broker).openBidding())
        .to.be.revertedWithCustomError(procurement, 'AlreadyFailed');
    });
  });
});
