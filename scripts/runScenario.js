const { ethers } = require("hardhat");
const crypto = require("crypto");
const { seedSystem } = require("./seed");
const { verifyOffchainIntegrity } = require("./verifyIntegrity");

async function runDefenseScenario() {
  const ctx = await seedSystem();
  const { loyaltyToken, partnerRegistry, personalOffers, signers } = ctx;

  const admin = signers[0];
  const oracle = signers.length > 1 ? signers[1] : admin;
  const partnerA = signers.length > 2 ? signers[2] : admin;

  let partnerB = signers.length > 3 ? signers[3] : null;
  let customer = signers.length > 4 ? signers[4] : null;

  if (!partnerB || !customer) {
    const rawKey = (process.env.ADMIN_PRIVATE_KEY || process.env.PRIVATE_KEY || "").trim();
    if (!rawKey) {
      throw new Error("Configure ADMIN_PRIVATE_KEY in .env to derive Partner B and Customer wallets.");
    }
    const derive = (tag) =>
      new ethers.Wallet(
        ethers.keccak256(ethers.toUtf8Bytes(`${rawKey}:${tag}`)),
        ethers.provider
      );
    partnerB = partnerB || derive("partnerB");
    customer = customer || derive("customer");

    for (const actor of [partnerB, customer]) {
      const bal = await ethers.provider.getBalance(actor.address);
      if (bal < ethers.parseEther("0.0005")) {
        await (
          await admin.sendTransaction({ to: actor.address, value: ethers.parseEther("0.001") })
        ).wait();
      }
    }
    if (!(await partnerRegistry.isActivePartner(partnerB.address))) {
      await (
        await partnerRegistry.connect(admin).registerPartner(partnerB.address, "Partner-Store-B")
      ).wait();
    }
  }

  console.log("\n==================================================================");
  console.log("  MAIN DEFENSE SCENARIO: Partner A -> Churn Offer -> Partner B");
  console.log("==================================================================");
  console.log(`Customer Wallet:  ${customer.address}`);
  console.log(`Partner A Store:  ${partnerA.address}`);
  console.log(`Partner B Store:  ${partnerB.address}`);
  console.log(`Oracle Service:   ${oracle.address}`);
  console.log("------------------------------------------------------------------");

  await verifyOffchainIntegrity(ctx);

  const steps = [];

  const purchaseUah = ethers.parseEther("500");
  const txReward = await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, purchaseUah);
  const rcptReward = await txReward.wait();
  const balAfterPurchase = await loyaltyToken.balanceOf(customer.address);
  steps.push({
    Step: "1. Purchase at Partner A (500 UAH -> +50 LPT)",
    Gas: Number(rcptReward.gasUsed),
    CustomerLPT: ethers.formatEther(balAfterPurchase),
    TxHash: rcptReward.hash.slice(0, 18) + "...",
  });

  const modelVersion = await personalOffers.activeModelVersion();
  const inputDataHash =
    "0x" +
    crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          customer_id: "DEMO-12347",
          frequency: 2,
          monetary: 500.0,
          recency: 142,
          wallet_address: customer.address.toLowerCase(),
        })
      )
      .digest("hex");

  const txOffer = await personalOffers
    .connect(oracle)
    .issueOffer(customer.address, ethers.parseEther("100"), 14, 7850, modelVersion, inputDataHash);
  const rcptOffer = await txOffer.wait();
  steps.push({
    Step: "2. Oracle issues Churn Offer (+100 LPT, p=78.5%)",
    Gas: Number(rcptOffer.gasUsed),
    CustomerLPT: ethers.formatEther(await loyaltyToken.balanceOf(customer.address)),
    TxHash: rcptOffer.hash.slice(0, 18) + "...",
  });

  const txClaim = await personalOffers.connect(customer).claimOffer(customer.address);
  const rcptClaim = await txClaim.wait();
  const balAfterClaim = await loyaltyToken.balanceOf(customer.address);
  steps.push({
    Step: "3. Customer claims Offer (+100 LPT minted)",
    Gas: Number(rcptClaim.gasUsed),
    CustomerLPT: ethers.formatEther(balAfterClaim),
    TxHash: rcptClaim.hash.slice(0, 18) + "...",
  });

  const redeemPts = ethers.parseEther("120");
  const txRedeem = await partnerRegistry
    .connect(partnerB)
    .redeemPoints(customer.address, partnerA.address, redeemPts);
  const rcptRedeem = await txRedeem.wait();
  const balAfterRedeem = await loyaltyToken.balanceOf(customer.address);
  const debtBeforeSettle = await partnerRegistry.getDebt(partnerA.address, partnerB.address);
  steps.push({
    Step: "4. Customer spends 120 LPT at Partner B (Debt A->B)",
    Gas: Number(rcptRedeem.gasUsed),
    CustomerLPT: ethers.formatEther(balAfterRedeem),
    TxHash: rcptRedeem.hash.slice(0, 18) + "...",
  });

  const txSettle = await partnerRegistry
    .connect(partnerA)
    .settleDebt(partnerB.address, debtBeforeSettle);
  const rcptSettle = await txSettle.wait();
  const debtAfterSettle = await partnerRegistry.getDebt(partnerA.address, partnerB.address);
  steps.push({
    Step: "5. Partner A settles 120 LPT debt with Partner B",
    Gas: Number(rcptSettle.gasUsed),
    CustomerLPT: ethers.formatEther(balAfterRedeem),
    TxHash: rcptSettle.hash.slice(0, 18) + "...",
  });

  console.table(steps);
  const totalScenarioGas = steps.reduce((acc, s) => acc + s.Gas, 0);
  console.log(`Debt A -> B before settlement: ${ethers.formatEther(debtBeforeSettle)} LPT`);
  console.log(`Debt A -> B after settlement:  ${ethers.formatEther(debtAfterSettle)} LPT`);
  console.log(`Final Customer Balance:        ${ethers.formatEther(balAfterRedeem)} LPT`);
  console.log(`Total Scenario Gas Used:       ${totalScenarioGas.toLocaleString()} gas`);
  console.log("==================================================================\n");
}

if (require.main === module) {
  runDefenseScenario()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { runDefenseScenario };
