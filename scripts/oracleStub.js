const { ethers } = require("hardhat");
const crypto = require("crypto");
const { seedSystem } = require("./seed");

function computeCustomerInputHash(c) {
  const canonical = JSON.stringify({
    customer_id: String(c.customer_id),
    frequency: Number(c.frequency),
    monetary: Number(c.monetary).toFixed(2),
    recency: Number(c.recency),
    wallet_address: c.wallet_address.toLowerCase(),
  });
  return "0x" + crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

async function runOracleStub(existingCtx = null) {
  const ctx = existingCtx || (await seedSystem());
  const { personalOffers, deploymentInfo, signers, snapshotData } = ctx;
  const oracle = signers.length > 1 ? signers[1] : signers[0];
  const modelVersion = await personalOffers.activeModelVersion();
  const bonusAmount = ethers.parseEther("100");
  const validDays = 14;

  console.log("\n==================================================================");
  console.log("  ORACLE STUB: Submitting Test Churn Predictions to Blockchain");
  console.log("==================================================================");
  console.log(`Oracle Signer:  ${oracle.address}`);
  console.log(`Model Version:  ${modelVersion}`);

  const issuedResults = [];
  for (const customer of snapshotData.customers) {
    if (customer.churn_score_bps < 5000) {
      console.log(
        `[SKIP] Customer #${customer.customer_id} (${customer.wallet_address}) score=${customer.churn_score_bps} bps (< 5000 bps threshold)`
      );
      continue;
    }

    const [isActive] = await personalOffers.getActiveOffer(customer.wallet_address);
    if (isActive) {
      console.log(`[SKIP] Customer #${customer.customer_id} already has an active offer`);
      continue;
    }

    const inputHash = computeCustomerInputHash(customer);
    const tx = await personalOffers
      .connect(oracle)
      .issueOffer(
        customer.wallet_address,
        bonusAmount,
        validDays,
        customer.churn_score_bps,
        modelVersion,
        inputHash
      );
    const receipt = await tx.wait();
    const stored = await personalOffers.getOffer(customer.wallet_address);

    console.log(
      `[ISSUED] Offer #${stored.offerId} -> wallet=${customer.wallet_address} | churn=${(
        customer.churn_score_bps / 100
      ).toFixed(2)}% | bonus=100 LPT | gas=${receipt.gasUsed} | tx=${receipt.hash}`
    );
    issuedResults.push({
      offerId: Number(stored.offerId),
      wallet: customer.wallet_address,
      churnScoreBps: customer.churn_score_bps,
      inputHash,
      gasUsed: Number(receipt.gasUsed),
      txHash: receipt.hash,
    });
  }

  console.log(`Total offers issued in run: ${issuedResults.length}`);
  console.log("==================================================================\n");
  return { ...ctx, issuedResults, deploymentInfo };
}

if (require.main === module) {
  runOracleStub()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { runOracleStub, computeCustomerInputHash };
