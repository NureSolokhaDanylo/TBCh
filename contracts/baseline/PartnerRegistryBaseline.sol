// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ILoyaltyToken} from "../interfaces/ILoyaltyToken.sol";

contract PartnerRegistryBaseline is Ownable, Pausable, ReentrancyGuard {
    uint256 public rewardRatePercent = 10;
    bytes32 public constant REASON_REDEMPTION = keccak256("PARTNER_REDEMPTION");
    ILoyaltyToken public loyaltyToken;

    struct PartnerUnpacked {
        string name;
        uint256 totalMinted;
        bool isActive;
        uint256 totalRedeemed;
        bool exists;
    }

    mapping(address => PartnerUnpacked) public partners;
    mapping(address => mapping(address => uint256)) public debtToPartner;

    event PartnerRegistered(address indexed partner, string name);
    event CustomerRewarded(
        address indexed customer,
        address indexed partner,
        uint256 purchaseAmount,
        uint256 pointsMinted
    );
    event RedemptionRecorded(
        address indexed customer,
        address indexed redeemer,
        address indexed issuer,
        uint256 amount
    );
    event SettlementCompleted(
        address indexed debtor,
        address indexed creditor,
        uint256 amount,
        uint256 remainingDebt
    );

    constructor(address tokenAddress, address initialOwner) Ownable(initialOwner) {
        require(tokenAddress != address(0), "PartnerRegistryBaseline: token address cannot be zero");
        loyaltyToken = ILoyaltyToken(tokenAddress);
    }

    function registerPartner(address partner, string memory name) external onlyOwner {
        require(partner != address(0), "PartnerRegistryBaseline: partner address is zero");
        require(bytes(name).length > 0, "PartnerRegistryBaseline: partner name cannot be empty");
        require(!partners[partner].exists, "PartnerRegistryBaseline: partner is already registered");

        partners[partner] = PartnerUnpacked({
            name: name,
            totalMinted: 0,
            isActive: true,
            totalRedeemed: 0,
            exists: true
        });
        emit PartnerRegistered(partner, name);
    }

    function rewardCustomer(address customer, uint256 purchaseAmount)
        external
        whenNotPaused
        nonReentrant
        returns (uint256)
    {
        require(partners[msg.sender].isActive, "PartnerRegistryBaseline: caller is not an active partner");
        require(customer != address(0), "PartnerRegistryBaseline: customer address cannot be zero");
        uint256 pointsMinted = (purchaseAmount * rewardRatePercent) / 100;
        require(pointsMinted > 0, "PartnerRegistryBaseline: calculated points must be positive");

        partners[msg.sender].totalMinted = partners[msg.sender].totalMinted + pointsMinted;
        emit CustomerRewarded(customer, msg.sender, purchaseAmount, pointsMinted);
        loyaltyToken.mint(customer, pointsMinted, msg.sender);
        return pointsMinted;
    }

    function redeemPoints(address customer, address issuer, uint256 pointsAmount)
        external
        whenNotPaused
        nonReentrant
    {
        require(partners[msg.sender].isActive, "PartnerRegistryBaseline: caller is not an active partner");
        require(customer != address(0) && issuer != address(0), "PartnerRegistryBaseline: zero address");
        require(pointsAmount > 0, "PartnerRegistryBaseline: points amount cannot be zero");
        require(partners[issuer].exists, "PartnerRegistryBaseline: unknown issuer partner");

        partners[msg.sender].totalRedeemed = partners[msg.sender].totalRedeemed + pointsAmount;
        if (issuer != msg.sender) {
            debtToPartner[issuer][msg.sender] = debtToPartner[issuer][msg.sender] + pointsAmount;
        }
        emit RedemptionRecorded(customer, msg.sender, issuer, pointsAmount);
        loyaltyToken.burnFromCustomer(customer, pointsAmount, REASON_REDEMPTION);
    }

    function settleDebt(address creditor, uint256 amount) external whenNotPaused nonReentrant {
        require(partners[msg.sender].exists, "PartnerRegistryBaseline: caller is not registered");
        require(creditor != address(0), "PartnerRegistryBaseline: creditor address is zero");
        require(
            amount > 0 && amount <= debtToPartner[msg.sender][creditor],
            "PartnerRegistryBaseline: invalid settlement"
        );

        debtToPartner[msg.sender][creditor] = debtToPartner[msg.sender][creditor] - amount;
        emit SettlementCompleted(msg.sender, creditor, amount, debtToPartner[msg.sender][creditor]);
    }
}
