// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ILoyaltyToken} from "../interfaces/ILoyaltyToken.sol";
import {IPartnerRegistry} from "../interfaces/IPartnerRegistry.sol";

contract PersonalOffersBaseline is Ownable, Pausable, ReentrancyGuard {
    enum OfferStatus {
        None,
        Issued,
        Claimed,
        Expired,
        Cancelled
    }

    ILoyaltyToken public loyaltyToken;
    IPartnerRegistry public partnerRegistry;
    address public oracleAddress;
    uint256 public offerCount;
    mapping(string => bool) public approvedModelVersions;

    struct OfferUnpacked {
        uint256 bonusPoints;
        uint256 issuedAt;
        uint256 expiresAt;
        uint256 churnScoreBps;
        OfferStatus status;
        uint256 offerId;
        string modelVersion;
        bytes32 inputDataHash;
    }

    mapping(address => OfferUnpacked) public customerOffers;

    event OfferIssued(
        uint256 indexed offerId,
        address indexed customer,
        uint256 bonusPoints,
        uint256 expiresAt,
        uint256 churnScoreBps,
        string modelVersion,
        bytes32 inputDataHash
    );
    event OfferClaimed(uint256 indexed offerId, address indexed customer, uint256 bonusPoints);

    constructor(
        address tokenAddress,
        address registryAddress,
        address initialOwner,
        address initialOracle,
        string memory initialModelVersion
    ) Ownable(initialOwner) {
        require(
            tokenAddress != address(0) && registryAddress != address(0) && initialOracle != address(0),
            "PersonalOffersBaseline: zero address"
        );
        loyaltyToken = ILoyaltyToken(tokenAddress);
        partnerRegistry = IPartnerRegistry(registryAddress);
        oracleAddress = initialOracle;
        approvedModelVersions[initialModelVersion] = true;
    }

    function issueOffer(
        address customer,
        uint256 bonusPoints,
        uint256 validDays,
        uint256 churnScoreBps,
        string memory modelVersion,
        bytes32 inputDataHash
    ) external whenNotPaused {
        require(msg.sender == oracleAddress, "PersonalOffersBaseline: caller is not the authorized oracle");
        require(customer != address(0), "PersonalOffersBaseline: customer address cannot be zero");
        require(bonusPoints > 0 && bonusPoints <= 500 ether, "PersonalOffersBaseline: invalid bonus points");
        require(validDays > 0 && validDays <= 90, "PersonalOffersBaseline: invalid validity period");
        require(churnScoreBps >= 5000 && churnScoreBps <= 10000, "PersonalOffersBaseline: invalid churn score");
        require(approvedModelVersions[modelVersion], "PersonalOffersBaseline: unapproved model version");
        require(inputDataHash != bytes32(0), "PersonalOffersBaseline: empty input hash");
        require(customerOffers[customer].status != OfferStatus.Issued, "PersonalOffersBaseline: active offer exists");

        offerCount = offerCount + 1;
        uint256 expiresAt = block.timestamp + (validDays * 1 days);
        customerOffers[customer] = OfferUnpacked({
            bonusPoints: bonusPoints,
            issuedAt: block.timestamp,
            expiresAt: expiresAt,
            churnScoreBps: churnScoreBps,
            status: OfferStatus.Issued,
            offerId: offerCount,
            modelVersion: modelVersion,
            inputDataHash: inputDataHash
        });

        emit OfferIssued(
            offerCount,
            customer,
            bonusPoints,
            expiresAt,
            churnScoreBps,
            modelVersion,
            inputDataHash
        );
    }

    function claimOffer(address customer) external whenNotPaused nonReentrant {
        require(
            msg.sender == customer || partnerRegistry.isActivePartner(msg.sender),
            "PersonalOffersBaseline: unauthorized claim caller"
        );
        require(customerOffers[customer].status == OfferStatus.Issued, "PersonalOffersBaseline: no active offer");
        require(block.timestamp <= customerOffers[customer].expiresAt, "PersonalOffersBaseline: offer expired");

        customerOffers[customer].status = OfferStatus.Claimed;
        emit OfferClaimed(
            customerOffers[customer].offerId,
            customer,
            customerOffers[customer].bonusPoints
        );
        loyaltyToken.mint(customer, customerOffers[customer].bonusPoints, address(this));
    }
}
