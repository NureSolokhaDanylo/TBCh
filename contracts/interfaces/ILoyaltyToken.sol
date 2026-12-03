// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title ILoyaltyToken
 * @author Danylo Solokha (PZPI-23-10)
 * @notice Interface of the coalition loyalty ERC-20 token used by registry and offer contracts.
 */
interface ILoyaltyToken {
    /**
     * @notice Mints loyalty points to a customer account.
     * @param to Customer wallet receiving tokens.
     * @param amount Token amount in wei (18 decimals).
     * @param initiator Partner or system contract initiating accrual.
     */
    function mint(address to, uint256 amount, address initiator) external;

    /**
     * @notice Burns loyalty points from a customer during partner redemption.
     * @param from Customer wallet spending tokens.
     * @param amount Token amount in wei to burn.
     * @param reason Machine-readable reason tag for audit events.
     */
    function burnFromCustomer(address from, uint256 amount, bytes32 reason) external;

    /**
     * @notice Burns expired loyalty points from an inactive customer wallet.
     * @param from Customer wallet whose points expired.
     * @param amount Token amount in wei to burn.
     */
    function burnExpired(address from, uint256 amount) external;
}
