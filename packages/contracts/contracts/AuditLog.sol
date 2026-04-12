// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title AuditLog
 * @notice Immutable, append-only event log for all CNP stage transitions
 *         across all procurement cycles. Intentionally decoupled from
 *         ProcurementContract — enables the audit viewer to query all
 *         cycles from a single stable contract address.
 *
 *         Only the authorized broker address may emit entries.
 */
contract AuditLog {
    address public broker;
    address public owner;

    enum CnpStage {
        TASK_ANNOUNCEMENT, // 0
        BID_SUBMISSION,    // 1
        AWARD,             // 2
        EXECUTION,         // 3
        DELIVERY,          // 4
        PAYMENT,           // 5
        FAILED             // 6
    }

    struct AuditEntry {
        bytes32 requirementId;
        CnpStage stage;
        address participantA;
        address participantB;
        bytes32 conversationId;
        string metadataJson; // Stage-specific structured data
        uint256 timestamp;
        uint256 blockNumber;
    }

    // requirementId → ordered list of audit entries
    mapping(bytes32 => AuditEntry[]) private _entries;

    // All requirement IDs ever recorded (for global queries)
    bytes32[] private _allRequirementIds;
    mapping(bytes32 => bool) private _seenRequirements;

    event ProcurementStageRecorded(
        bytes32 indexed requirementId,
        CnpStage indexed stage,
        address indexed participantA,
        address participantB,
        bytes32 conversationId,
        string metadataJson,
        uint256 timestamp,
        uint256 blockNumber
    );

    error Unauthorized();

    modifier onlyBroker() {
        if (msg.sender != broker) revert Unauthorized();
        _;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    constructor(address _broker) {
        broker = _broker;
        owner = msg.sender;
    }

    /**
     * @notice Transfer broker authorization to a new address.
     *         Used to authorize the ProcurementContract after deployment.
     *         Owner only.
     */
    function setBroker(address newBroker) external onlyOwner {
        broker = newBroker;
    }

    /**
     * @notice Emit an audit entry. Broker only.
     */
    function recordEntry(
        bytes32 requirementId,
        CnpStage stage,
        address participantA,
        address participantB,
        bytes32 conversationId,
        string calldata metadataJson
    ) external onlyBroker {
        AuditEntry memory entry = AuditEntry({
            requirementId: requirementId,
            stage: stage,
            participantA: participantA,
            participantB: participantB,
            conversationId: conversationId,
            metadataJson: metadataJson,
            timestamp: block.timestamp,
            blockNumber: block.number
        });

        _entries[requirementId].push(entry);

        if (!_seenRequirements[requirementId]) {
            _seenRequirements[requirementId] = true;
            _allRequirementIds.push(requirementId);
        }

        emit ProcurementStageRecorded(
            requirementId,
            stage,
            participantA,
            participantB,
            conversationId,
            metadataJson,
            block.timestamp,
            block.number
        );
    }

    /**
     * @notice Get all audit entries for a specific requirement.
     */
    function getEntries(bytes32 requirementId) external view returns (AuditEntry[] memory) {
        return _entries[requirementId];
    }

    /**
     * @notice Get all requirement IDs that have been recorded.
     */
    function getAllRequirementIds() external view returns (bytes32[] memory) {
        return _allRequirementIds;
    }

    /**
     * @notice Get entry count for a requirement.
     */
    function getEntryCount(bytes32 requirementId) external view returns (uint256) {
        return _entries[requirementId].length;
    }
}
