# Coalition Loyalty Program with Churn Prediction (LR2 Blockchain Part)

Repository for Laboratory Work #2 in the course "Blockchain Technology and Machine Learning" (KhNURE, PZPI-23-10, Danylo Solokha).

## Architecture

The blockchain subsystem contains three Solidity `0.8.24` smart contracts built on OpenZeppelin `5.0.2`:
- `contracts/LoyaltyToken.sol` (`LPT`): ERC-20 loyalty point token with authorized minting, customer redemption burning, expired-point burning, and emergency pause.
- `contracts/PartnerRegistry.sol`: coalition merchant registry, 10% purchase reward calculation, cross-partner point redemption, and inter-partner debt clearing (`debtToPartner`).
- `contracts/PersonalOffers.sol`: finite state machine (`None`, `Issued`, `Claimed`, `Expired`, `Cancelled`) for ML churn-retention offers, storing model result (`churnScoreBps`), `modelVersion`, and `inputDataHash`, plus SHA-256 snapshot integrity anchors for off-chain SQLite data.

## Project layout

```text
loyaltychurndapp/
├── contracts/
│   ├── interfaces/          # ILoyaltyToken.sol, IPartnerRegistry.sol
│   ├── baseline/            # Pre-optimization reference contracts for gas benchmark
│   ├── LoyaltyToken.sol
│   ├── PartnerRegistry.sol
│   └── PersonalOffers.sol
├── scripts/
│   ├── deploy.js            # Deploys and wires all 3 contracts
│   ├── seed.js              # Registers Partner A/B and commits SQLite snapshot hash
│   ├── oracleStub.js        # Submits test ML churn predictions from Oracle role
│   ├── verifyIntegrity.js   # Verifies genuine vs tampered off-chain snapshot files
│   ├── runScenario.js       # Runs end-to-end coalition defense scenario
│   └── generate_charts_and_diagrams.py
├── oracle/
│   └── offchain_storage.py  # Builds SQLite loyalty_offchain.db and JSON/CSV snapshots
├── test/
│   ├── loyalty.test.js      # 38 unit, FSM, time-travel, snapshot, and integration tests
│   └── gasBenchmark.test.js # Deterministic gas benchmark and before/after comparison
├── data/
│   ├── sample_retail_rfm.csv
│   ├── rfm_snapshot_batch1.json
│   ├── gas_metrics.json
│   └── slither_report.txt
└── docs/
    ├── diagrams/            # Editable .drawio diagrams
    └── figures/             # 300-DPI PNG charts and updated UML diagrams
```

## Quick start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment template:
   ```bash
   cp .env.example .env
   ```
3. Build off-chain SQLite database and deterministic RFM snapshot:
   ```bash
   python oracle/offchain_storage.py
   ```
4. Run all 39 automated tests and gas benchmarks:
   ```bash
   npm test
   ```
5. Run code coverage (`100%` lines, `97.52%` branches):
   ```bash
   npm run coverage
   ```
6. Run static security analysis (`Slither`):
   ```bash
   npm run slither
   ```
7. Run the complete defense scenario and off-chain file integrity check in one command:
   ```bash
   npm run demo:inprocess
   ```

## Local node workflow

Run a local Hardhat JSON-RPC node in Terminal 1:
```bash
npm run node
```

Run deployment, seeding, oracle stub, and full scenario in Terminal 2:
```bash
npm run deploy:local
npm run seed:local
npm run oracle:local
npm run verify-integrity:local
npm run scenario:local
```

## Sepolia deployment and verification

Set `SEPOLIA_RPC_URL` and `ADMIN_PRIVATE_KEY` (and optional `ORACLE_PRIVATE_KEY` and `ETHERSCAN_API_KEY`) in `.env`, then run:
```bash
npm run deploy:sepolia
npm run seed:sepolia
npm run oracle:sepolia
npm run verify-integrity:sepolia
```

Verify source code on Blockscout or Etherscan using the exact commands printed by `deploy:sepolia`.

### Deployed contracts (Ethereum Sepolia, Chain ID 11155111)

| Contract | Sepolia Address | Explorer Link |
|---|---|---|
| `LoyaltyToken` | `0x6427A343B7594051c1FD1cb7CdD7FD681e413C89` | `https://eth-sepolia.blockscout.com/address/0x6427A343B7594051c1FD1cb7CdD7FD681e413C89` |
| `PartnerRegistry` | `0x1fABB0696572E15d4670d444f5aE0110007501ff` | `https://eth-sepolia.blockscout.com/address/0x1fABB0696572E15d4670d444f5aE0110007501ff` |
| `PersonalOffers` | `0x8813da24AA27e4f8Be24cB8e0F08c5a5F395F253` | `https://eth-sepolia.blockscout.com/address/0x8813da24AA27e4f8Be24cB8e0F08c5a5F395F253` |
