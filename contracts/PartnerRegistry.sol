// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ILoyaltyToken} from "./interfaces/ILoyaltyToken.sol";
import {IPartnerRegistry} from "./interfaces/IPartnerRegistry.sol";

/**
 * @title PartnerRegistry
 * @author Danylo Solokha (PZPI-23-10)
 * @notice Manages coalition merchant partners, point rewards, cross-partner redemptions, and debt clearing.
 */
contract PartnerRegistry is Ownable, Pausable, ReentrancyGuard, IPartnerRegistry {
    uint256 public constant REWARD_RATE_PERCENT = 10;
    bytes32 public constant REASON_REDEMPTION = keccak256("PARTNER_REDEMPTION");

    ILoyaltyToken public immutable loyaltyToken;

    struct Partner {
        bool isActive;
        bool exists;
        uint96 totalMinted;
        uint96 totalRedeemed;
    }

    mapping(address => Partner) private _partners;
    mapping(address => string) public partnerNames;
    mapping(address => mapping(address => uint256)) public debtToPartner;

    error ZeroAddress();
    error ZeroAmountNotAllowed();
    error EmptyPartnerName();
    error PartnerAlreadyRegistered(address partner);
    error PartnerNotFound(address partner);
    error UnauthorizedPartner(address caller);
    error InvalidIssuerPartner(address issuer);
    error InvalidSettlementAmount(uint256 requested, uint256 currentDebt);
    error AmountOverflow();

    event PartnerRegistered(address indexed partner, string name);
    event PartnerDeactivated(address indexed partner);
    event PartnerReactivated(address indexed partner);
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

    modifier onlyActivePartner() {
        if (!_partners[msg.sender].isActive) {
            revert UnauthorizedPartner(msg.sender);
        }
        _;
    }

    /**
     * @notice Initializes the PartnerRegistry linked to the coalition LoyaltyToken.
     * @param tokenAddress Deployed LoyaltyToken contract address.
     * @param initialOwner Coalition administrator address.
     */
    constructor(address tokenAddress, address initialOwner) Ownable(initialOwner) {
        if (tokenAddress == address(0)) revert ZeroAddress();
        loyaltyToken = ILoyaltyToken(tokenAddress);
    }

    /**
     * @notice Registers a new merchant partner into the coalition.
     * @param partner Wallet address of the merchant partner.
     * @param name Human-readable display name of the store.
     */
    function registerPartner(address partner, string calldata name) external onlyOwner {
        if (partner == address(0)) revert ZeroAddress();
        if (bytes(name).length == 0) revert EmptyPartnerName();
        if (_partners[partner].exists) revert PartnerAlreadyRegistered(partner);

        _partners[partner] = Partner({
            isActive: true,
            exists: true,
            totalMinted: 0,
            totalRedeemed: 0
        });
        partnerNames[partner] = name;

        emit PartnerRegistered(partner, name);
    }

    /**
     * @notice Deactivates an existing partner, blocking new point issuance and redemption.
     * @param partner Wallet address of the partner to deactivate.
     */
    function deactivatePartner(address partner) external onlyOwner {
        Partner storage p = _partners[partner];
        if (!p.exists) revert PartnerNotFound(partner);
        if (!p.isActive) revert UnauthorizedPartner(partner);

        p.isActive = false;
        emit PartnerDeactivated(partner);
    }

    /**
     * @notice Reactivates a previously deactivated coalition partner.
     * @param partner Wallet address of the partner to reactivate.
     */
    function reactivatePartner(address partner) external onlyOwner {
        Partner storage p = _partners[partner];
        if (!p.exists) revert PartnerNotFound(partner);
        if (p.isActive) revert PartnerAlreadyRegistered(partner);

        p.isActive = true;
        emit PartnerReactivated(partner);
    }

    /**
     * @notice Pauses partner reward, redemption, and settlement operations.
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @notice Unpauses partner operations.
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /**
     * @notice Accrues 10% loyalty points to a customer for a completed purchase.
     * @param customer Wallet address of the buyer.
     * @param purchaseAmount Purchase amount scaled by 1e18 (e.g., 500e18 for 500 UAH).
     * @return pointsMinted Exact amount of LPT minted in wei.
     */
    function rewardCustomer(address customer, uint256 purchaseAmount)
        external
        whenNotPaused
        nonReentrant
        onlyActivePartner
        returns (uint256 pointsMinted)
    {
        if (customer == address(0)) revert ZeroAddress();
        pointsMinted = (purchaseAmount * REWARD_RATE_PERCENT) / 100;
        if (pointsMinted == 0) revert ZeroAmountNotAllowed();

        Partner storage p = _partners[msg.sender];
        uint256 newTotalMinted = uint256(p.totalMinted) + pointsMinted;
        if (newTotalMinted > type(uint96).max) revert AmountOverflow();
        p.totalMinted = uint96(newTotalMinted);

        emit CustomerRewarded(customer, msg.sender, purchaseAmount, pointsMinted);
        loyaltyToken.mint(customer, pointsMinted, msg.sender);
    }

    /**
     * @notice Redeems customer loyalty points at the calling partner store and records inter-partner debt.
     * @param customer Customer wallet spending points.
     * @param issuer Partner store where the points were originally earned.
     * @param pointsAmount Amount of LPT in wei to redeem.
     */
    function redeemPoints(address customer, address issuer, uint256 pointsAmount)
        external
        whenNotPaused
        nonReentrant
        onlyActivePartner
    {
        if (customer == address(0) || issuer == address(0)) revert ZeroAddress();
        if (pointsAmount == 0) revert ZeroAmountNotAllowed();
        if (!_partners[issuer].exists) revert InvalidIssuerPartner(issuer);

        Partner storage redeemerPartner = _partners[msg.sender];
        uint256 newTotalRedeemed = uint256(redeemerPartner.totalRedeemed) + pointsAmount;
        if (newTotalRedeemed > type(uint96).max) revert AmountOverflow();
        redeemerPartner.totalRedeemed = uint96(newTotalRedeemed);

        if (issuer != msg.sender) {
            unchecked {
                debtToPartner[issuer][msg.sender] += pointsAmount;
            }
        }

        emit RedemptionRecorded(customer, msg.sender, issuer, pointsAmount);
        loyaltyToken.burnFromCustomer(customer, pointsAmount, REASON_REDEMPTION);
    }

    /**
     * @notice Records financial clearing of inter-partner debt by the debtor partner.
     * @param creditor Partner store to whom the calling partner owes settlement.
     * @param amount Amount of debt in LPT units settled off-chain or cleared.
     */
    function settleDebt(address creditor, uint256 amount)
        external
        whenNotPaused
        nonReentrant
    {
        if (!_partners[msg.sender].exists) revert UnauthorizedPartner(msg.sender);
        if (creditor == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmountNotAllowed();

        uint256 currentDebt = debtToPartner[msg.sender][creditor];
        if (amount > currentDebt) {
            revert InvalidSettlementAmount(amount, currentDebt);
        }

        uint256 remaining;
        unchecked {
            remaining = currentDebt - amount;
        }
        debtToPartner[msg.sender][creditor] = remaining;

        emit SettlementCompleted(msg.sender, creditor, amount, remaining);
    }

    /**
     * @notice Checks whether an address is currently an active registered partner.
     * @param partner Address to check.
     * @return True if partner is registered and active.
     */
    function isActivePartner(address partner) external view override returns (bool) {
        return _partners[partner].isActive;
    }

    /**
     * @notice Returns full accounting metadata for a partner store.
     * @param partner Partner wallet address.
     * @return name Store display name.
     * @return isActive Whether partner can currently issue/redeem points.
     * @return totalMinted Cumulative LPT minted by this partner.
     * @return totalRedeemed Cumulative LPT redeemed at this partner.
     */
    function getPartner(address partner)
        external
        view
        returns (string memory name, bool isActive, uint96 totalMinted, uint96 totalRedeemed)
    {
        Partner memory p = _partners[partner];
        return (partnerNames[partner], p.isActive, p.totalMinted, p.totalRedeemed);
    }

    /**
     * @notice Returns outstanding clearing debt owed by debtor to creditor.
     * @param debtor Issuing partner address.
     * @param creditor Redeeming partner address.
     * @return Outstanding debt in LPT wei.
     */
    function getDebt(address debtor, address creditor) external view returns (uint256) {
        return debtToPartner[debtor][creditor];
    }
}
