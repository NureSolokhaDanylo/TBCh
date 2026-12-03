// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ILoyaltyToken} from "./interfaces/ILoyaltyToken.sol";

/**
 * @title LoyaltyToken
 * @author Danylo Solokha (PZPI-23-10)
 * @notice Coalition loyalty point token (LPT) with controlled accrual, redemption burn, and expiry burn.
 */
contract LoyaltyToken is ERC20, Ownable, Pausable, ILoyaltyToken {
    bytes32 public constant REASON_EXPIRED = keccak256("POINTS_EXPIRED");

    address public registryContract;
    address public offersContract;
    address public oracleAddress;

    error ZeroAddress();
    error ZeroAmountNotAllowed();
    error UnauthorizedCaller(address caller);
    error InsufficientPointsBalance(address account, uint256 available, uint256 required);

    event RegistryAddressUpdated(address indexed oldRegistry, address indexed newRegistry);
    event OffersAddressUpdated(address indexed oldOffers, address indexed newOffers);
    event OracleUpdated(address indexed oldOracle, address indexed newOracle);
    event PointsMinted(address indexed customer, address indexed initiator, uint256 amount);
    event PointsBurned(address indexed customer, uint256 amount, bytes32 indexed reason);

    modifier onlyRegistryOrOffers() {
        if (msg.sender != registryContract && msg.sender != offersContract) {
            revert UnauthorizedCaller(msg.sender);
        }
        _;
    }

    modifier onlyOwnerOrOracle() {
        if (msg.sender != owner() && msg.sender != oracleAddress) {
            revert UnauthorizedCaller(msg.sender);
        }
        _;
    }

    /**
     * @notice Deploys the coalition loyalty ERC-20 token.
     * @param initialOwner Coalition administrator address.
     * @param initialOracle Initial oracle service address.
     */
    constructor(address initialOwner, address initialOracle)
        ERC20("Coalition Loyalty Point", "LPT")
        Ownable(initialOwner)
    {
        if (initialOracle == address(0)) revert ZeroAddress();
        oracleAddress = initialOracle;
        emit OracleUpdated(address(0), initialOracle);
    }

    /**
     * @notice Configures the authorized PartnerRegistry contract address.
     * @param newRegistry Deployed PartnerRegistry contract address.
     */
    function setRegistryAddress(address newRegistry) external onlyOwner {
        if (newRegistry == address(0)) revert ZeroAddress();
        address oldRegistry = registryContract;
        registryContract = newRegistry;
        emit RegistryAddressUpdated(oldRegistry, newRegistry);
    }

    /**
     * @notice Configures the authorized PersonalOffers contract address.
     * @param newOffers Deployed PersonalOffers contract address.
     */
    function setOffersAddress(address newOffers) external onlyOwner {
        if (newOffers == address(0)) revert ZeroAddress();
        address oldOffers = offersContract;
        offersContract = newOffers;
        emit OffersAddressUpdated(oldOffers, newOffers);
    }

    /**
     * @notice Replaces the authorized oracle service wallet address.
     * @param newOracle New oracle wallet address.
     */
    function setOracleAddress(address newOracle) external onlyOwner {
        if (newOracle == address(0)) revert ZeroAddress();
        address oldOracle = oracleAddress;
        oracleAddress = newOracle;
        emit OracleUpdated(oldOracle, newOracle);
    }

    /**
     * @notice Pauses all token minting, burning, and transfers in an emergency.
     */
    function pause() external onlyOwner {
        _pause();
    }

    /**
     * @notice Resumes token operations after an emergency pause.
     */
    function unpause() external onlyOwner {
        _unpause();
    }

    /**
     * @notice Mints loyalty points for a customer from an authorized business contract.
     * @param to Customer wallet receiving LPT tokens.
     * @param amount Amount of LPT in wei to mint.
     * @param initiator Partner merchant or offer contract initiating minting.
     */
    function mint(address to, uint256 amount, address initiator)
        external
        override
        whenNotPaused
        onlyRegistryOrOffers
    {
        if (to == address(0) || initiator == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmountNotAllowed();

        _mint(to, amount);
        emit PointsMinted(to, initiator, amount);
    }

    /**
     * @notice Burns loyalty points from a customer wallet during redemption.
     * @param from Customer wallet spending points.
     * @param amount Amount of LPT in wei to burn.
     * @param reason Reason code hashed as bytes32.
     */
    function burnFromCustomer(address from, uint256 amount, bytes32 reason)
        external
        override
        whenNotPaused
        onlyRegistryOrOffers
    {
        if (from == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmountNotAllowed();

        uint256 currentBalance = balanceOf(from);
        if (currentBalance < amount) {
            revert InsufficientPointsBalance(from, currentBalance, amount);
        }

        _burn(from, amount);
        emit PointsBurned(from, amount, reason);
    }

    /**
     * @notice Burns expired loyalty points from an inactive customer wallet.
     * @param from Customer wallet whose points expired.
     * @param amount Amount of LPT in wei to burn.
     */
    function burnExpired(address from, uint256 amount)
        external
        override
        whenNotPaused
        onlyOwnerOrOracle
    {
        if (from == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmountNotAllowed();

        uint256 currentBalance = balanceOf(from);
        if (currentBalance < amount) {
            revert InsufficientPointsBalance(from, currentBalance, amount);
        }

        _burn(from, amount);
        emit PointsBurned(from, amount, REASON_EXPIRED);
    }

    function _update(address from, address to, uint256 value) internal override whenNotPaused {
        super._update(from, to, value);
    }
}
