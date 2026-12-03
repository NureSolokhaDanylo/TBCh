const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function sha256Bytes32(str) {
  return "0x" + crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

describe("Gas Benchmark & Before/After Optimizations (LR2)", function () {
  const MODEL_V1_HASH = sha256Bytes32("churn-rf-stub-v1.0.0");
  const MODEL_V1_STR = "churn-rf-stub-v1.0.0-sha256-6b36414cb22eae62765b13a4390f5d5cf4c5";
  const INPUT_HASH = sha256Bytes32('{"customer_id":"12347","recency":142}');
  const SNAPSHOT_HASH = sha256Bytes32("snapshot-batch-1");

  it("measures all state-changing functions and proves >=2 gas optimizations", async function () {
    const [admin, oracle, newOracle, partnerA, partnerB, customer, customer2] =
      await ethers.getSigners();

    const LoyaltyToken = await ethers.getContractFactory("LoyaltyToken");

    const tokenOpt = await LoyaltyToken.deploy(admin.address, oracle.address);
    await tokenOpt.waitForDeployment();
    const gasDeployToken = Number((await tokenOpt.deploymentTransaction().wait()).gasUsed);

    const PartnerRegistry = await ethers.getContractFactory("PartnerRegistry");
    const regOpt = await PartnerRegistry.deploy(await tokenOpt.getAddress(), admin.address);
    await regOpt.waitForDeployment();
    const gasDeployRegOpt = Number((await regOpt.deploymentTransaction().wait()).gasUsed);

    const PersonalOffers = await ethers.getContractFactory("PersonalOffers");
    const offersOpt = await PersonalOffers.deploy(
      await tokenOpt.getAddress(),
      await regOpt.getAddress(),
      admin.address,
      oracle.address,
      MODEL_V1_HASH
    );
    await offersOpt.waitForDeployment();
    const gasDeployOffersOpt = Number((await offersOpt.deploymentTransaction().wait()).gasUsed);

    const gasSetReg = Number(
      (await (await tokenOpt.connect(admin).setRegistryAddress(await regOpt.getAddress())).wait()).gasUsed
    );
    const gasSetOffers = Number(
      (await (await tokenOpt.connect(admin).setOffersAddress(await offersOpt.getAddress())).wait()).gasUsed
    );

    const tokenBase = await LoyaltyToken.deploy(admin.address, oracle.address);
    await tokenBase.waitForDeployment();

    const PartnerRegistryBaseline = await ethers.getContractFactory("PartnerRegistryBaseline");
    const regBase = await PartnerRegistryBaseline.deploy(await tokenBase.getAddress(), admin.address);
    await regBase.waitForDeployment();
    const gasDeployRegBase = Number((await regBase.deploymentTransaction().wait()).gasUsed);

    const PersonalOffersBaseline = await ethers.getContractFactory("PersonalOffersBaseline");
    const offersBase = await PersonalOffersBaseline.deploy(
      await tokenBase.getAddress(),
      await regBase.getAddress(),
      admin.address,
      oracle.address,
      MODEL_V1_STR
    );
    await offersBase.waitForDeployment();
    const gasDeployOffersBase = Number((await offersBase.deploymentTransaction().wait()).gasUsed);

    await (await tokenBase.connect(admin).setRegistryAddress(await regBase.getAddress())).wait();
    await (await tokenBase.connect(admin).setOffersAddress(await offersBase.getAddress())).wait();

    const gasRegPartnerOpt = Number(
      (await (await regOpt.connect(admin).registerPartner(partnerA.address, "Partner Store A")).wait()).gasUsed
    );
    await (await regOpt.connect(admin).registerPartner(partnerB.address, "Partner Store B")).wait();

    const gasRegPartnerBase = Number(
      (await (await regBase.connect(admin).registerPartner(partnerA.address, "Partner Store A")).wait()).gasUsed
    );
    await (await regBase.connect(admin).registerPartner(partnerB.address, "Partner Store B")).wait();

    const gasRewardOpt = Number(
      (await (await regOpt.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("500"))).wait())
        .gasUsed
    );
    const gasRewardBase = Number(
      (
        await (
          await regBase.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("500"))
        ).wait()
      ).gasUsed
    );

    const gasRecordSnapshot = Number(
      (
        await (
          await offersOpt
            .connect(oracle)
            .recordSnapshot(1, SNAPSHOT_HASH, 5, "sqlite://data/loyalty_offchain.db#batch=1")
        ).wait()
      ).gasUsed
    );

    const gasIssueOpt = Number(
      (
        await (
          await offersOpt
            .connect(oracle)
            .issueOffer(customer.address, ethers.parseEther("100"), 14, 7850, MODEL_V1_HASH, INPUT_HASH)
        ).wait()
      ).gasUsed
    );
    const gasIssueBase = Number(
      (
        await (
          await offersBase
            .connect(oracle)
            .issueOffer(customer.address, ethers.parseEther("100"), 14, 7850, MODEL_V1_STR, INPUT_HASH)
        ).wait()
      ).gasUsed
    );

    const gasClaimOpt = Number(
      (await (await offersOpt.connect(customer).claimOffer(customer.address)).wait()).gasUsed
    );
    const gasClaimBase = Number(
      (await (await offersBase.connect(customer).claimOffer(customer.address)).wait()).gasUsed
    );

    const gasRedeemOpt = Number(
      (
        await (
          await regOpt
            .connect(partnerB)
            .redeemPoints(customer.address, partnerA.address, ethers.parseEther("120"))
        ).wait()
      ).gasUsed
    );
    const gasRedeemBase = Number(
      (
        await (
          await regBase
            .connect(partnerB)
            .redeemPoints(customer.address, partnerA.address, ethers.parseEther("120"))
        ).wait()
      ).gasUsed
    );

    const gasSettleOpt = Number(
      (
        await (
          await regOpt.connect(partnerA).settleDebt(partnerB.address, ethers.parseEther("120"))
        ).wait()
      ).gasUsed
    );
    const gasSettleBase = Number(
      (
        await (
          await regBase.connect(partnerA).settleDebt(partnerB.address, ethers.parseEther("120"))
        ).wait()
      ).gasUsed
    );

    const gasIssueWarm = Number(
      (
        await (
          await offersOpt
            .connect(oracle)
            .issueOffer(customer2.address, ethers.parseEther("50"), 7, 8100, MODEL_V1_HASH, INPUT_HASH)
        ).wait()
      ).gasUsed
    );
    await time.increase(8 * 24 * 3600);
    const gasExpireOffer = Number(
      (await (await offersOpt.connect(admin).expireOffer(customer2.address)).wait()).gasUsed
    );

    const gasRewardWarm = Number(
      (
        await (
          await regOpt.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("500"))
        ).wait()
      ).gasUsed
    );

    await (
      await offersOpt
        .connect(oracle)
        .issueOffer(customer2.address, ethers.parseEther("50"), 7, 8100, MODEL_V1_HASH, INPUT_HASH)
    ).wait();
    const gasCancelOffer = Number(
      (await (await offersOpt.connect(admin).cancelOffer(customer2.address)).wait()).gasUsed
    );

    const gasBurnExpired = Number(
      (await (await tokenOpt.connect(oracle).burnExpired(customer.address, ethers.parseEther("10"))).wait())
        .gasUsed
    );

    const gasSetOracle = Number(
      (await (await offersOpt.connect(admin).setOracleAddress(newOracle.address)).wait()).gasUsed
    );
    const gasRegModel = Number(
      (
        await (
          await offersOpt.connect(admin).registerModelVersion(sha256Bytes32("churn-rf-v2"))
        ).wait()
      ).gasUsed
    );
    const gasPause = Number((await (await offersOpt.connect(admin).pause()).wait()).gasUsed);
    const gasUnpause = Number((await (await offersOpt.connect(admin).unpause()).wait()).gasUsed);
    const gasDeactivatePartner = Number(
      (await (await regOpt.connect(admin).deactivatePartner(partnerB.address)).wait()).gasUsed
    );
    const gasReactivatePartner = Number(
      (await (await regOpt.connect(admin).reactivatePartner(partnerB.address)).wait()).gasUsed
    );

    expect(gasIssueOpt).to.be.lessThan(gasIssueBase);
    expect(gasRegPartnerOpt).to.be.lessThan(gasRegPartnerBase);

    const metrics = {
      deployments: {
        LoyaltyToken: gasDeployToken,
        PartnerRegistry_Baseline: gasDeployRegBase,
        PartnerRegistry_Optimized: gasDeployRegOpt,
        PersonalOffers_Baseline: gasDeployOffersBase,
        PersonalOffers_Optimized: gasDeployOffersOpt,
      },
      functions: {
        setRegistryAddress: gasSetReg,
        setOffersAddress: gasSetOffers,
        registerPartner: gasRegPartnerOpt,
        deactivatePartner: gasDeactivatePartner,
        reactivatePartner: gasReactivatePartner,
        rewardCustomer: gasRewardOpt,
        recordSnapshot: gasRecordSnapshot,
        issueOffer: gasIssueOpt,
        claimOffer: gasClaimOpt,
        expireOffer: gasExpireOffer,
        cancelOffer: gasCancelOffer,
        redeemPoints: gasRedeemOpt,
        settleDebt: gasSettleOpt,
        burnExpired: gasBurnExpired,
        setOracleAddress: gasSetOracle,
        registerModelVersion: gasRegModel,
        pause: gasPause,
        unpause: gasUnpause,
      },
      comparison: [
        {
          operation: "issueOffer (Struct Packing + bytes32)",
          baseline: gasIssueBase,
          optimized: gasIssueOpt,
          saved: gasIssueBase - gasIssueOpt,
          savedPct: Number((((gasIssueBase - gasIssueOpt) / gasIssueBase) * 100).toFixed(2)),
        },
        {
          operation: "registerPartner (Partner Slot Packing)",
          baseline: gasRegPartnerBase,
          optimized: gasRegPartnerOpt,
          saved: gasRegPartnerBase - gasRegPartnerOpt,
          savedPct: Number(
            (((gasRegPartnerBase - gasRegPartnerOpt) / gasRegPartnerBase) * 100).toFixed(2)
          ),
        },
        {
          operation: "rewardCustomer (Immutable + Packed)",
          baseline: gasRewardBase,
          optimized: gasRewardOpt,
          saved: gasRewardBase - gasRewardOpt,
          savedPct: Number((((gasRewardBase - gasRewardOpt) / gasRewardBase) * 100).toFixed(2)),
        },
        {
          operation: "redeemPoints (Immutable + Unchecked)",
          baseline: gasRedeemBase,
          optimized: gasRedeemOpt,
          saved: gasRedeemBase - gasRedeemOpt,
          savedPct: Number((((gasRedeemBase - gasRedeemOpt) / gasRedeemBase) * 100).toFixed(2)),
        },
        {
          operation: "claimOffer (Packed Status + Immutable)",
          baseline: gasClaimBase,
          optimized: gasClaimOpt,
          saved: gasClaimBase - gasClaimOpt,
          savedPct: Number((((gasClaimBase - gasClaimOpt) / gasClaimBase) * 100).toFixed(2)),
        },
        {
          operation: "settleDebt (Unchecked Math)",
          baseline: gasSettleBase,
          optimized: gasSettleOpt,
          saved: gasSettleBase - gasSettleOpt,
          savedPct: Number((((gasSettleBase - gasSettleOpt) / gasSettleBase) * 100).toFixed(2)),
        },
      ],
      warmFollowUp: {
        rewardCustomerWarm: gasRewardWarm,
        issueOfferWarm: gasIssueWarm,
      },
      scenarioTotalGas:
        gasRewardOpt + gasIssueOpt + gasClaimOpt + gasRedeemOpt + gasSettleOpt,
    };

    if (!process.env.__SOLIDITY_COVERAGE_RUNNING) {
      const outDir = path.join(__dirname, "..", "data");
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(path.join(outDir, "gas_metrics.json"), JSON.stringify(metrics, null, 2));
    }

    console.log("\n--- BEFORE vs AFTER GAS OPTIMIZATION ---");
    console.table(metrics.comparison);
  });
});
