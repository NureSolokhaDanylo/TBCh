// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title IPartnerRegistry
 * @author Danylo Solokha (PZPI-23-10)
 * @notice Read-only interface of PartnerRegistry consumed by PersonalOffers.
 */
interface IPartnerRegistry {
    /**
     * @notice Checks whether a given address is an active coalition partner.
     * @param partner Merchant wallet address to query.
     * @return True if partner is registered and active.
     */
    function isActivePartner(address partner) external view returns (bool);
}
