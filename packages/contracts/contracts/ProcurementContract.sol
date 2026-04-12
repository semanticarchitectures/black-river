// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title ProcurementContract
 * @notice One instance per CNP procurement cycle. Holds escrowed USDC and
 *         enforces stage-gate transitions. The stage machine is the authoritative
 *         on-chain state — the broker cannot skip stages.
 *
 *         Stage machine:
 *         TASK_ANNOUNCEMENT → BID_SUBMISSION → AWARD → EXECUTION → DELIVERY → PAYMENT
 *                                                                            → FAILED (from any stage)
 *
 *         Only the broker address may call state-transition functions.
 *         USDC escrow is released atomically with the PAYMENT transition.
 *
 *         AuditLog writes are the broker's responsibility (via HardhatChainAdapter /
 *         TempoChainAdapter). This contract emits Solidity events only.
 */
contract ProcurementContract is ReentrancyGuard {
    // ─── Types ───────────────────────────────────────────────────────────

    enum CnpStage {
        TASK_ANNOUNCEMENT, // 0
        BID_SUBMISSION,    // 1
        AWARD,             // 2
        EXECUTION,         // 3
        DELIVERY,          // 4
        PAYMENT,           // 5
        FAILED             // 6
    }

    // ─── State ───────────────────────────────────────────────────────────

    bytes32 public requirementId;
    address public consumer;
    address public broker;
    address public awardedProducer;
    IERC20 public usdcToken;
    uint256 public escrowAmount;
    CnpStage public currentStage;
    uint256 public createdAt;

    // ─── Events ──────────────────────────────────────────────────────────

    event StageTransitioned(CnpStage indexed fromStage, CnpStage indexed toStage, uint256 timestamp);
    event EscrowDeposited(address indexed from, uint256 amount);
    event PaymentReleased(address indexed to, uint256 amount);
    event ContractFailed(string reason, uint256 timestamp);

    // ─── Errors ──────────────────────────────────────────────────────────

    error Unauthorized();
    error InvalidStageTransition(CnpStage from, CnpStage to);
    error AlreadyFailed();
    error EscrowAlreadyDeposited();
    error EscrowNotDeposited();
    error TransferFailed();
    error NotInDeliveryStage();

    // ─── Modifiers ───────────────────────────────────────────────────────

    modifier onlyBroker() {
        if (msg.sender != broker) revert Unauthorized();
        _;
    }

    modifier notFailed() {
        if (currentStage == CnpStage.FAILED) revert AlreadyFailed();
        _;
    }

    // ─── Constructor ─────────────────────────────────────────────────────

    constructor(
        bytes32 _requirementId,
        address _consumer,
        address _broker,
        address _usdcToken
    ) {
        requirementId = _requirementId;
        consumer = _consumer;
        broker = _broker;
        usdcToken = IERC20(_usdcToken);
        currentStage = CnpStage.TASK_ANNOUNCEMENT;
        createdAt = block.timestamp;
    }

    // ─── Stage transitions ────────────────────────────────────────────────

    function openBidding() external onlyBroker notFailed {
        _requireStage(CnpStage.TASK_ANNOUNCEMENT, CnpStage.BID_SUBMISSION);
        currentStage = CnpStage.BID_SUBMISSION;
        emit StageTransitioned(CnpStage.TASK_ANNOUNCEMENT, CnpStage.BID_SUBMISSION, block.timestamp);
    }

    function award(address producer) external onlyBroker notFailed {
        _requireStage(CnpStage.BID_SUBMISSION, CnpStage.AWARD);
        awardedProducer = producer;
        currentStage = CnpStage.AWARD;
        emit StageTransitioned(CnpStage.BID_SUBMISSION, CnpStage.AWARD, block.timestamp);
    }

    /**
     * @notice Deposit USDC escrow. Called after award, before execution.
     *         Caller must have approved this contract for at least `amount` USDC.
     */
    function depositEscrow(uint256 amount) external notFailed {
        if (escrowAmount > 0) revert EscrowAlreadyDeposited();
        if (currentStage != CnpStage.AWARD) revert InvalidStageTransition(currentStage, CnpStage.AWARD);
        bool ok = usdcToken.transferFrom(msg.sender, address(this), amount);
        if (!ok) revert TransferFailed();
        escrowAmount = amount;
        emit EscrowDeposited(msg.sender, amount);
    }

    function startExecution() external onlyBroker notFailed {
        if (escrowAmount == 0) revert EscrowNotDeposited();
        _requireStage(CnpStage.AWARD, CnpStage.EXECUTION);
        currentStage = CnpStage.EXECUTION;
        emit StageTransitioned(CnpStage.AWARD, CnpStage.EXECUTION, block.timestamp);
    }

    function recordDelivery() external onlyBroker notFailed {
        _requireStage(CnpStage.EXECUTION, CnpStage.DELIVERY);
        currentStage = CnpStage.DELIVERY;
        emit StageTransitioned(CnpStage.EXECUTION, CnpStage.DELIVERY, block.timestamp);
    }

    /**
     * @notice Verify delivery and release escrowed USDC to the awarded producer.
     */
    function verifyDelivery() external onlyBroker nonReentrant notFailed {
        if (currentStage != CnpStage.DELIVERY) revert NotInDeliveryStage();
        address producer = awardedProducer;
        uint256 amount = escrowAmount;
        escrowAmount = 0;
        currentStage = CnpStage.PAYMENT;
        bool ok = usdcToken.transfer(producer, amount);
        if (!ok) revert TransferFailed();
        emit PaymentReleased(producer, amount);
        emit StageTransitioned(CnpStage.DELIVERY, CnpStage.PAYMENT, block.timestamp);
    }

    /**
     * @notice Fail the contract and return escrow to consumer.
     */
    function failContract(string calldata reason) external onlyBroker nonReentrant {
        if (currentStage == CnpStage.FAILED) revert AlreadyFailed();
        CnpStage from = currentStage;
        uint256 refundAmount = escrowAmount;
        escrowAmount = 0;
        currentStage = CnpStage.FAILED;
        if (refundAmount > 0) {
            bool ok = usdcToken.transfer(consumer, refundAmount);
            if (!ok) revert TransferFailed();
        }
        emit ContractFailed(reason, block.timestamp);
        emit StageTransitioned(from, CnpStage.FAILED, block.timestamp);
    }

    // ─── Views ────────────────────────────────────────────────────────────

    function getStageIndex() external view returns (uint8) {
        return uint8(currentStage);
    }

    // ─── Internal helpers ─────────────────────────────────────────────────

    function _requireStage(CnpStage expected, CnpStage next) internal view {
        if (currentStage != expected) revert InvalidStageTransition(currentStage, next);
    }
}
