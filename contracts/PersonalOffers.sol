// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ILoyaltyToken} from "./interfaces/ILoyaltyToken.sol";
import {IPartnerRegistry} from "./interfaces/IPartnerRegistry.sol";

/**
 * @title PersonalOffers
 * @author Danylo Solokha (PZPI-23-10)
 * @notice Finite state machine managing churn-retention personal offers, ML provenance, and off-chain snapshot hashes.
 */
contract PersonalOffers is Ownable, Pausable, ReentrancyGuard {
    enum OfferStatus {
        None,
        Issued,
        Claimed,
        Expired,
        Cancelled
    }

    uint96 public constant MAX_BONUS_POINTS = 500 ether;
    uint32 public constant MAX_VALID_DAYS = 90;
    uint16 public constant MIN_CHURN_SCORE_BPS = 5000;
    uint16 public constant MAX_CHURN_SCORE_BPS = 10000;

    ILoyaltyToken public immutable loyaltyToken;
    IPartnerRegistry public immutable partnerRegistry;

    address public oracleAddress;
    bytes32 public activeModelVersion;
    uint56 public offerCount;

    struct Offer {
        uint96 bonusPoints;
        uint40 issuedAt;
        uint40 expiresAt;
        uint16 churnScoreBps;
        OfferStatus status;
        uint56 offerId;
        bytes32 modelVersion;
        bytes32 inputDataHash;
    }

    struct SnapshotRecord {
        bytes32 dataHash;
        uint40 recordedAt;
        uint32 recordCount;
        string storageUri;
    }

    mapping(address => Offer) private _customerOffers;
    mapping(bytes32 => bool) public approvedModelVersions;
    mapping(uint256 => SnapshotRecord) public snapshots;

    error ZeroAddress();
    error ZeroAmountNotAllowed();
    error EmptyHashNotAllowed();
    error OnlyOracleAllowed(address caller);
    error UnauthorizedClaimCaller(address caller);
    error BonusExceedsCap(uint256 requested, uint256 cap);
    error InvalidValidityPeriod(uint32 validDays);
    error InvalidChurnScore(uint16 scoreBps);
    error UnapprovedModelVersion(bytes32 modelVersion);
    error InvalidStateTransition(OfferStatus current, OfferStatus target);
    error OfferDeadlinePassed(uint40 expiresAt, uint40 currentTimestamp);
    error OfferNotYetExpired(uint40 expiresAt, uint40 currentTimestamp);
    error SnapshotAlreadyRecorded(uint256 batchId);
    error SnapshotNotFound(uint256 batchId);

    event OracleUpdated(address indexed oldOracle, address indexed newOracle);
    event ModelVersionRegistered(bytes32 indexed modelVersion);
    event SnapshotRecorded(
        uint256 indexed batchId,
        bytes32 indexed dataHash,
        uint32 recordCount,
        string storageUri
    );
    event OfferIssued(
        uint56 indexed offerId,
        address indexed customer,
        uint96 bonusPoints,
        uint40 expiresAt,
        uint16 churnScoreBps,
        bytes32 modelVersion,
        bytes32 inputDataHash
    );
    event OfferClaimed(uint56 indexed offerId, address indexed customer, uint96 bonusPoints);
    event OfferExpiredEvent(uint56 indexed offerId, address indexed customer);
    event OfferCancelled(uint56 indexed offerId, address indexed customer);

    modifier onlyOracle() {
        if (msg.sender != oracleAddress) {
            revert OnlyOracleAllowed(msg.sender);
        }
        _;
    }

    /**
     * @notice Deploys PersonalOffers wired to LoyaltyToken, PartnerRegistry, and initial oracle.
     * @param tokenAddress Deployed LoyaltyToken address.
     * @param registryAddress Deployed PartnerRegistry address.
     * @param initialOwner Coalition administrator address.
     * @param initialOracle Initial oracle service wallet address.
     * @param initialModelVersion Initial registered ML model hash (or stub version hash).
     */
    constructor(
        address tokenAddress,
        address registryAddress,
        address initialOwner,
        address initialOracle,
        bytes32 initialModelVersion
    ) Ownable(initialOwner) {
        if (
            tokenAddress == address(0) ||
            registryAddress == address(0) ||
            initialOracle == address(0)
        ) {
            revert ZeroAddress();
        }
        if (initialModelVersion == bytes32(0)) revert EmptyHashNotAllowed();

        loyaltyToken = ILoyaltyToken(tokenAddress);
        partnerRegistry = IPartnerRegistry(registryAddress);
        oracleAddress = initialOracle;
        activeModelVersion = initialModelVersion;
        approvedModelVersions[initialModelVersion] = true;

        emit OracleUpdated(address(0), initialOracle);
        emit ModelVersionRegistered(initialModelVersion);
    }

    /**
     * @notice Replaces the oracle wallet address authorized to submit ML predictions.
     * @param newOracle New oracle wallet address.
     */
    function setOracleAddress(address newOracle) external onlyOwner {
        if (newOracle == address(0)) revert ZeroAddress();
        address oldOracle = oracleAddress;
        oracleAddress = newOracle;
        emit OracleUpdated(oldOracle, newOracle);
    }

    /**
     * @notice Approves a new ML model artifact hash and sets it as current version.
     * @param modelVersion SHA-256 hash of the serialized model artifact.
     */
    function registerModelVersion(bytes32 modelVersion) external onlyOwner {
        if (modelVersion == bytes32(0)) revert EmptyHashNotAllowed();
        approvedModelVersions[modelVersion] = true;
        activeModelVersion = modelVersion;
        emit ModelVersionRegistered(modelVersion);
    }

    /**
     * @notice Pauses offer issuance and claiming in an emergency.
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @notice Resumes offer issuance and claiming after an emergency pause.
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /**
     * @notice Commits the cryptographic hash of an off-chain RFM dataset batch to the blockchain.
     * @param batchId Sequential identifier of the analytics snapshot batch.
     * @param dataHash SHA-256 hash of the canonical off-chain snapshot file.
     * @param recordCount Number of customer records in the snapshot.
     * @param storageUri Off-chain database/file locator URI (contains no PII).
     */
    function recordSnapshot(
        uint256 batchId,
        bytes32 dataHash,
        uint32 recordCount,
        string calldata storageUri
    ) external whenNotPaused onlyOracle {
        if (dataHash == bytes32(0)) revert EmptyHashNotAllowed();
        if (recordCount == 0) revert ZeroAmountNotAllowed();
        if (snapshots[batchId].recordedAt != 0) revert SnapshotAlreadyRecorded(batchId);

        snapshots[batchId] = SnapshotRecord({
            dataHash: dataHash,
            recordedAt: uint40(block.timestamp),
            recordCount: recordCount,
            storageUri: storageUri
        });

        emit SnapshotRecorded(batchId, dataHash, recordCount, storageUri);
    }

    /**
     * @notice Verifies whether a locally computed file hash matches the on-chain snapshot commitment.
     * @param batchId Batch identifier to verify against.
     * @param computedHash SHA-256 hash computed from the local off-chain file.
     * @return isValid True if the hashes match identically.
     */
    function verifySnapshotIntegrity(uint256 batchId, bytes32 computedHash)
        external
        view
        returns (bool isValid)
    {
        SnapshotRecord storage snap = snapshots[batchId];
        if (snap.recordedAt == 0) revert SnapshotNotFound(batchId);
        return snap.dataHash == computedHash;
    }

    /**
     * @notice Issues a retention bonus offer for an at-risk customer based on ML churn prediction.
     * @param customer Target customer wallet address.
     * @param bonusPoints Bonus LPT tokens in wei (capped by MAX_BONUS_POINTS).
     * @param validDays Offer validity window in days (1..MAX_VALID_DAYS).
     * @param churnScoreBps Predicted churn probability in basis points (5000..10000).
     * @param modelVersion Registered SHA-256 hash of the ML model that produced the prediction.
     * @param inputDataHash SHA-256 hash of the customer's off-chain RFM feature vector.
     */
    function issueOffer(
        address customer,
        uint96 bonusPoints,
        uint32 validDays,
        uint16 churnScoreBps,
        bytes32 modelVersion,
        bytes32 inputDataHash
    ) external whenNotPaused onlyOracle {
        if (customer == address(0)) revert ZeroAddress();
        if (bonusPoints == 0) revert ZeroAmountNotAllowed();
        if (bonusPoints > MAX_BONUS_POINTS) revert BonusExceedsCap(bonusPoints, MAX_BONUS_POINTS);
        if (validDays == 0 || validDays > MAX_VALID_DAYS) revert InvalidValidityPeriod(validDays);
        if (churnScoreBps < MIN_CHURN_SCORE_BPS || churnScoreBps > MAX_CHURN_SCORE_BPS) {
            revert InvalidChurnScore(churnScoreBps);
        }
        if (!approvedModelVersions[modelVersion]) revert UnapprovedModelVersion(modelVersion);
        if (inputDataHash == bytes32(0)) revert EmptyHashNotAllowed();

        Offer storage current = _customerOffers[customer];
        if (current.status == OfferStatus.Issued) {
            revert InvalidStateTransition(OfferStatus.Issued, OfferStatus.Issued);
        }

        uint56 newOfferId;
        unchecked {
            newOfferId = ++offerCount;
        }
        uint40 issuedAt = uint40(block.timestamp);
        uint40 expiresAt = issuedAt + uint40(validDays) * 1 days;

        _customerOffers[customer] = Offer({
            bonusPoints: bonusPoints,
            issuedAt: issuedAt,
            expiresAt: expiresAt,
            churnScoreBps: churnScoreBps,
            status: OfferStatus.Issued,
            offerId: newOfferId,
            modelVersion: modelVersion,
            inputDataHash: inputDataHash
        });

        emit OfferIssued(
            newOfferId,
            customer,
            bonusPoints,
            expiresAt,
            churnScoreBps,
            modelVersion,
            inputDataHash
        );
    }

    /**
     * @notice Claims an active retention offer before its expiration deadline, minting bonus LPT.
     * @param customer Wallet address of the customer whose offer is claimed.
     */
    function claimOffer(address customer) external whenNotPaused nonReentrant {
        if (msg.sender != customer && !partnerRegistry.isActivePartner(msg.sender)) {
            revert UnauthorizedClaimCaller(msg.sender);
        }

        Offer storage offer = _customerOffers[customer];
        if (offer.status != OfferStatus.Issued) {
            revert InvalidStateTransition(offer.status, OfferStatus.Claimed);
        }
        if (block.timestamp > offer.expiresAt) {
            revert OfferDeadlinePassed(offer.expiresAt, uint40(block.timestamp));
        }

        offer.status = OfferStatus.Claimed;
        uint96 bonus = offer.bonusPoints;
        uint56 id = offer.offerId;

        emit OfferClaimed(id, customer, bonus);
        loyaltyToken.mint(customer, bonus, address(this));
    }

    /**
     * @notice Transitions an unclaimed offer past its deadline to the Expired state.
     * @param customer Wallet address of the customer with an overdue offer.
     */
    function expireOffer(address customer) external whenNotPaused {
        Offer storage offer = _customerOffers[customer];
        if (offer.status != OfferStatus.Issued) {
            revert InvalidStateTransition(offer.status, OfferStatus.Expired);
        }
        if (block.timestamp <= offer.expiresAt) {
            revert OfferNotYetExpired(offer.expiresAt, uint40(block.timestamp));
        }

        offer.status = OfferStatus.Expired;
        emit OfferExpiredEvent(offer.offerId, customer);
    }

    /**
     * @notice Emergency administrative cancellation of an issued offer (e.g., compromised oracle recovery).
     * @param customer Wallet address of the customer whose active offer is cancelled.
     */
    function cancelOffer(address customer) external onlyOwner {
        Offer storage offer = _customerOffers[customer];
        if (offer.status != OfferStatus.Issued) {
            revert InvalidStateTransition(offer.status, OfferStatus.Cancelled);
        }

        offer.status = OfferStatus.Cancelled;
        emit OfferCancelled(offer.offerId, customer);
    }

    /**
     * @notice Returns the latest offer structure and ML provenance metadata for a customer.
     * @param customer Customer wallet address.
     * @return Offer record including status, deadline, churn score, model version, and input data hash.
     */
    function getOffer(address customer) external view returns (Offer memory) {
        return _customerOffers[customer];
    }

    /**
     * @notice Returns whether a customer currently has a claimable, non-expired retention offer.
     * @param customer Customer wallet address.
     * @return isActive True if status is Issued and current block timestamp is within expiresAt.
     * @return offer Full Offer structure.
     */
    function getActiveOffer(address customer)
        external
        view
        returns (bool isActive, Offer memory offer)
    {
        offer = _customerOffers[customer];
        isActive = (offer.status == OfferStatus.Issued && block.timestamp <= offer.expiresAt);
    }
}
