const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");
const crypto = require("crypto");

function sha256Bytes32(str) {
  return "0x" + crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

describe("Coalition Loyalty & Churn Prediction System (LR2)", function () {
  const MODEL_V1 = sha256Bytes32("churn-rf-stub-v1.0.0");
  const MODEL_V2 = sha256Bytes32("churn-rf-prod-v2.0.0");
  const INPUT_HASH_1 = sha256Bytes32('{"customer_id":"12347","recency":142,"frequency":2,"monetary":418.7}');
  const SNAPSHOT_HASH_1 = sha256Bytes32("genuine-rfm-batch-1-payload");
  const TAMPERED_HASH_1 = sha256Bytes32("tampered-rfm-batch-1-payload");
  const ONE_DAY = 24 * 60 * 60;

  let admin, oracle, newOracle, partnerA, partnerB, customer, customer2, stranger;
  let loyaltyToken, partnerRegistry, personalOffers;

  beforeEach(async function () {
    [admin, oracle, newOracle, partnerA, partnerB, customer, customer2, stranger] =
      await ethers.getSigners();

    const LoyaltyToken = await ethers.getContractFactory("LoyaltyToken");
    loyaltyToken = await LoyaltyToken.deploy(admin.address, oracle.address);
    await loyaltyToken.waitForDeployment();

    const PartnerRegistry = await ethers.getContractFactory("PartnerRegistry");
    partnerRegistry = await PartnerRegistry.deploy(await loyaltyToken.getAddress(), admin.address);
    await partnerRegistry.waitForDeployment();

    const PersonalOffers = await ethers.getContractFactory("PersonalOffers");
    personalOffers = await PersonalOffers.deploy(
      await loyaltyToken.getAddress(),
      await partnerRegistry.getAddress(),
      admin.address,
      oracle.address,
      MODEL_V1
    );
    await personalOffers.waitForDeployment();

    await loyaltyToken.connect(admin).setRegistryAddress(await partnerRegistry.getAddress());
    await loyaltyToken.connect(admin).setOffersAddress(await personalOffers.getAddress());

    await partnerRegistry.connect(admin).registerPartner(partnerA.address, "Partner Store A");
    await partnerRegistry.connect(admin).registerPartner(partnerB.address, "Partner Store B");
  });

  describe("1. LoyaltyToken (ERC-20, Roles, Burn & Pause)", function () {
    it("initializes metadata, owner, and oracle address accurately", async function () {
      expect(await loyaltyToken.name()).to.equal("Coalition Loyalty Point");
      expect(await loyaltyToken.symbol()).to.equal("LPT");
      expect(await loyaltyToken.decimals()).to.equal(18);
      expect(await loyaltyToken.owner()).to.equal(admin.address);
      expect(await loyaltyToken.oracleAddress()).to.equal(oracle.address);
    });

    it("reverts LoyaltyToken deployment when initialOracle is zero address", async function () {
      const LoyaltyToken = await ethers.getContractFactory("LoyaltyToken");
      await expect(
        LoyaltyToken.deploy(admin.address, ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");
    });

    it("updates registry, offers, and oracle addresses with events and rejects zero addresses", async function () {
      await expect(loyaltyToken.connect(admin).setRegistryAddress(ethers.ZeroAddress))
        .to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");
      await expect(loyaltyToken.connect(admin).setOffersAddress(ethers.ZeroAddress))
        .to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");
      await expect(loyaltyToken.connect(admin).setOracleAddress(ethers.ZeroAddress))
        .to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");

      await expect(loyaltyToken.connect(admin).setOracleAddress(newOracle.address))
        .to.emit(loyaltyToken, "OracleUpdated")
        .withArgs(oracle.address, newOracle.address);
      expect(await loyaltyToken.oracleAddress()).to.equal(newOracle.address);
    });

    it("rejects admin setters from non-owner accounts", async function () {
      await expect(
        loyaltyToken.connect(stranger).setOracleAddress(newOracle.address)
      ).to.be.revertedWithCustomError(loyaltyToken, "OwnableUnauthorizedAccount");
      await expect(
        loyaltyToken.connect(stranger).setRegistryAddress(stranger.address)
      ).to.be.revertedWithCustomError(loyaltyToken, "OwnableUnauthorizedAccount");
      await expect(
        loyaltyToken.connect(stranger).setOffersAddress(stranger.address)
      ).to.be.revertedWithCustomError(loyaltyToken, "OwnableUnauthorizedAccount");
    });

    it("blocks direct minting and burning by unauthorized accounts", async function () {
      await expect(
        loyaltyToken.connect(stranger).mint(customer.address, ethers.parseEther("10"), stranger.address)
      )
        .to.be.revertedWithCustomError(loyaltyToken, "UnauthorizedCaller")
        .withArgs(stranger.address);

      await expect(
        loyaltyToken.connect(partnerA).burnFromCustomer(customer.address, ethers.parseEther("5"), MODEL_V1)
      )
        .to.be.revertedWithCustomError(loyaltyToken, "UnauthorizedCaller")
        .withArgs(partnerA.address);
    });

    it("validates zero address and zero amount guards inside mint and burnFromCustomer", async function () {
      await loyaltyToken.connect(admin).setRegistryAddress(admin.address);

      await expect(
        loyaltyToken.connect(admin).mint(ethers.ZeroAddress, 100n, admin.address)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");
      await expect(
        loyaltyToken.connect(admin).mint(customer.address, 100n, ethers.ZeroAddress)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");
      await expect(
        loyaltyToken.connect(admin).mint(customer.address, 0n, admin.address)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAmountNotAllowed");

      await expect(
        loyaltyToken.connect(admin).burnFromCustomer(ethers.ZeroAddress, 100n, MODEL_V1)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");
      await expect(
        loyaltyToken.connect(admin).burnFromCustomer(customer.address, 0n, MODEL_V1)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAmountNotAllowed");
    });

    it("allows oracle and owner to burn expired points and blocks strangers", async function () {
      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("500"));
      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("50"));

      await expect(
        loyaltyToken.connect(stranger).burnExpired(customer.address, ethers.parseEther("10"))
      ).to.be.revertedWithCustomError(loyaltyToken, "UnauthorizedCaller");

      await expect(
        loyaltyToken.connect(oracle).burnExpired(customer.address, ethers.parseEther("20"))
      )
        .to.emit(loyaltyToken, "PointsBurned")
        .withArgs(customer.address, ethers.parseEther("20"), await loyaltyToken.REASON_EXPIRED());

      await expect(
        loyaltyToken.connect(admin).burnExpired(customer.address, ethers.parseEther("10"))
      ).to.emit(loyaltyToken, "PointsBurned");

      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("20"));
    });

    it("reverts burnExpired on zero address, zero amount, or insufficient balance", async function () {
      await expect(
        loyaltyToken.connect(oracle).burnExpired(ethers.ZeroAddress, 10n)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAddress");

      await expect(
        loyaltyToken.connect(oracle).burnExpired(customer.address, 0n)
      ).to.be.revertedWithCustomError(loyaltyToken, "ZeroAmountNotAllowed");

      await expect(
        loyaltyToken.connect(oracle).burnExpired(customer.address, ethers.parseEther("1"))
      ).to.be.revertedWithCustomError(loyaltyToken, "InsufficientPointsBalance");
    });

    it("enforces emergency pause across minting, burning, and ERC-20 transfers", async function () {
      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("200"));

      await loyaltyToken.connect(admin).pause();
      await expect(
        loyaltyToken.connect(customer).transfer(customer2.address, ethers.parseEther("5"))
      ).to.be.revertedWithCustomError(loyaltyToken, "EnforcedPause");
      await expect(
        partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("100"))
      ).to.be.revertedWithCustomError(loyaltyToken, "EnforcedPause");
      await expect(
        loyaltyToken.connect(oracle).burnExpired(customer.address, ethers.parseEther("5"))
      ).to.be.revertedWithCustomError(loyaltyToken, "EnforcedPause");

      await loyaltyToken.connect(admin).unpause();
      await loyaltyToken.connect(customer).transfer(customer2.address, ethers.parseEther("5"));
      expect(await loyaltyToken.balanceOf(customer2.address)).to.equal(ethers.parseEther("5"));
    });

    it("rejects pause and unpause calls on LoyaltyToken from non-owner", async function () {
      await expect(loyaltyToken.connect(stranger).pause()).to.be.revertedWithCustomError(
        loyaltyToken,
        "OwnableUnauthorizedAccount"
      );
      await loyaltyToken.connect(admin).pause();
      await expect(loyaltyToken.connect(stranger).unpause()).to.be.revertedWithCustomError(
        loyaltyToken,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  describe("2. PartnerRegistry (Merchant Lifecycle & Inter-Partner Clearing)", function () {
    it("reverts constructor when tokenAddress is zero", async function () {
      const PartnerRegistry = await ethers.getContractFactory("PartnerRegistry");
      await expect(
        PartnerRegistry.deploy(ethers.ZeroAddress, admin.address)
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAddress");
    });

    it("validates partner registration inputs and prevents duplicates", async function () {
      await expect(
        partnerRegistry.connect(admin).registerPartner(ethers.ZeroAddress, "Bad")
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAddress");

      await expect(
        partnerRegistry.connect(admin).registerPartner(stranger.address, "")
      ).to.be.revertedWithCustomError(partnerRegistry, "EmptyPartnerName");

      await expect(
        partnerRegistry.connect(admin).registerPartner(partnerA.address, "Duplicate")
      ).to.be.revertedWithCustomError(partnerRegistry, "PartnerAlreadyRegistered");
    });

    it("deactivates and reactivates partners with proper access guards", async function () {
      await expect(partnerRegistry.connect(admin).deactivatePartner(stranger.address))
        .to.be.revertedWithCustomError(partnerRegistry, "PartnerNotFound");
      await expect(partnerRegistry.connect(admin).reactivatePartner(stranger.address))
        .to.be.revertedWithCustomError(partnerRegistry, "PartnerNotFound");
      await expect(partnerRegistry.connect(admin).reactivatePartner(partnerA.address))
        .to.be.revertedWithCustomError(partnerRegistry, "PartnerAlreadyRegistered");

      await expect(partnerRegistry.connect(admin).deactivatePartner(partnerA.address))
        .to.emit(partnerRegistry, "PartnerDeactivated")
        .withArgs(partnerA.address);

      await expect(partnerRegistry.connect(admin).deactivatePartner(partnerA.address))
        .to.be.revertedWithCustomError(partnerRegistry, "UnauthorizedPartner");

      await expect(
        partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("100"))
      ).to.be.revertedWithCustomError(partnerRegistry, "UnauthorizedPartner");

      await expect(partnerRegistry.connect(admin).reactivatePartner(partnerA.address))
        .to.emit(partnerRegistry, "PartnerReactivated")
        .withArgs(partnerA.address);

      expect(await partnerRegistry.isActivePartner(partnerA.address)).to.equal(true);
    });

    it("accrues 10% loyalty points on rewardCustomer and updates partner statistics", async function () {
      await expect(
        partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("500"))
      )
        .to.emit(partnerRegistry, "CustomerRewarded")
        .withArgs(customer.address, partnerA.address, ethers.parseEther("500"), ethers.parseEther("50"));

      const [, isActive, totalMinted, totalRedeemed] = await partnerRegistry.getPartner(partnerA.address);
      expect(isActive).to.equal(true);
      expect(totalMinted).to.equal(ethers.parseEther("50"));
      expect(totalRedeemed).to.equal(0n);
      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("50"));
    });

    it("rejects rewardCustomer on zero address, zero minted points, or uint96 overflow", async function () {
      await expect(
        partnerRegistry.connect(partnerA).rewardCustomer(ethers.ZeroAddress, ethers.parseEther("100"))
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAddress");

      await expect(
        partnerRegistry.connect(partnerA).rewardCustomer(customer.address, 5n)
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAmountNotAllowed");

      const hugePurchase = (2n ** 96n) * 10n;
      await expect(
        partnerRegistry.connect(partnerA).rewardCustomer(customer.address, hugePurchase)
      ).to.be.revertedWithCustomError(partnerRegistry, "AmountOverflow");
    });

    it("records cross-partner debt on redeemPoints and skips self-debt when issuer equals redeemer", async function () {
      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("1000"));

      await expect(
        partnerRegistry
          .connect(partnerB)
          .redeemPoints(customer.address, partnerA.address, ethers.parseEther("40"))
      )
        .to.emit(partnerRegistry, "RedemptionRecorded")
        .withArgs(customer.address, partnerB.address, partnerA.address, ethers.parseEther("40"));

      expect(await partnerRegistry.getDebt(partnerA.address, partnerB.address)).to.equal(
        ethers.parseEther("40")
      );

      await partnerRegistry
        .connect(partnerA)
        .redeemPoints(customer.address, partnerA.address, ethers.parseEther("20"));
      expect(await partnerRegistry.getDebt(partnerA.address, partnerA.address)).to.equal(0n);
      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("40"));
    });

    it("rejects invalid redeemPoints inputs and insufficient customer balances", async function () {
      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("100"));

      await expect(
        partnerRegistry.connect(partnerB).redeemPoints(ethers.ZeroAddress, partnerA.address, 10n)
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAddress");

      await expect(
        partnerRegistry.connect(partnerB).redeemPoints(customer.address, ethers.ZeroAddress, 10n)
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAddress");

      await expect(
        partnerRegistry.connect(partnerB).redeemPoints(customer.address, partnerA.address, 0n)
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAmountNotAllowed");

      await expect(
        partnerRegistry.connect(partnerB).redeemPoints(customer.address, stranger.address, 10n)
      ).to.be.revertedWithCustomError(partnerRegistry, "InvalidIssuerPartner");

      await expect(
        partnerRegistry
          .connect(partnerB)
          .redeemPoints(customer.address, partnerA.address, ethers.parseEther("50"))
      ).to.be.revertedWithCustomError(loyaltyToken, "InsufficientPointsBalance");
    });

    it("clears partial and full debt in settleDebt and blocks invalid settlements", async function () {
      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("1000"));
      await partnerRegistry
        .connect(partnerB)
        .redeemPoints(customer.address, partnerA.address, ethers.parseEther("80"));

      await expect(
        partnerRegistry.connect(stranger).settleDebt(partnerB.address, ethers.parseEther("10"))
      ).to.be.revertedWithCustomError(partnerRegistry, "UnauthorizedPartner");

      await expect(
        partnerRegistry.connect(partnerA).settleDebt(ethers.ZeroAddress, ethers.parseEther("10"))
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAddress");

      await expect(
        partnerRegistry.connect(partnerA).settleDebt(partnerB.address, 0n)
      ).to.be.revertedWithCustomError(partnerRegistry, "ZeroAmountNotAllowed");

      await expect(
        partnerRegistry.connect(partnerA).settleDebt(partnerB.address, ethers.parseEther("90"))
      ).to.be.revertedWithCustomError(partnerRegistry, "InvalidSettlementAmount");

      await expect(
        partnerRegistry.connect(partnerA).settleDebt(partnerB.address, ethers.parseEther("30"))
      )
        .to.emit(partnerRegistry, "SettlementCompleted")
        .withArgs(partnerA.address, partnerB.address, ethers.parseEther("30"), ethers.parseEther("50"));

      await partnerRegistry.connect(admin).deactivatePartner(partnerA.address);
      await expect(
        partnerRegistry.connect(partnerA).settleDebt(partnerB.address, ethers.parseEther("50"))
      )
        .to.emit(partnerRegistry, "SettlementCompleted")
        .withArgs(partnerA.address, partnerB.address, ethers.parseEther("50"), 0n);

      expect(await partnerRegistry.getDebt(partnerA.address, partnerB.address)).to.equal(0n);
    });

    it("blocks PartnerRegistry mutations while paused", async function () {
      await partnerRegistry.connect(admin).pause();
      await expect(
        partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("100"))
      ).to.be.revertedWithCustomError(partnerRegistry, "EnforcedPause");

      await partnerRegistry.connect(admin).unpause();
      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("100"));
      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("10"));
    });

    it("rejects admin lifecycle and pause calls on PartnerRegistry from non-owner", async function () {
      await expect(
        partnerRegistry.connect(stranger).registerPartner(stranger.address, "Rogue")
      ).to.be.revertedWithCustomError(partnerRegistry, "OwnableUnauthorizedAccount");
      await expect(
        partnerRegistry.connect(stranger).deactivatePartner(partnerA.address)
      ).to.be.revertedWithCustomError(partnerRegistry, "OwnableUnauthorizedAccount");
      await expect(
        partnerRegistry.connect(stranger).reactivatePartner(partnerA.address)
      ).to.be.revertedWithCustomError(partnerRegistry, "OwnableUnauthorizedAccount");
      await expect(partnerRegistry.connect(stranger).pause()).to.be.revertedWithCustomError(
        partnerRegistry,
        "OwnableUnauthorizedAccount"
      );
      await partnerRegistry.connect(admin).pause();
      await expect(partnerRegistry.connect(stranger).unpause()).to.be.revertedWithCustomError(
        partnerRegistry,
        "OwnableUnauthorizedAccount"
      );
    });

    it("rejects redeemPoints from unauthorized partner or when paused", async function () {
      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("200"));
      await expect(
        partnerRegistry
          .connect(stranger)
          .redeemPoints(customer.address, partnerA.address, ethers.parseEther("10"))
      ).to.be.revertedWithCustomError(partnerRegistry, "UnauthorizedPartner");

      await partnerRegistry.connect(admin).pause();
      await expect(
        partnerRegistry
          .connect(partnerB)
          .redeemPoints(customer.address, partnerA.address, ethers.parseEther("10"))
      ).to.be.revertedWithCustomError(partnerRegistry, "EnforcedPause");
      await expect(
        partnerRegistry.connect(partnerA).settleDebt(partnerB.address, ethers.parseEther("1"))
      ).to.be.revertedWithCustomError(partnerRegistry, "EnforcedPause");
    });

    it("rejects redeemPoints on uint96 cumulative overflow", async function () {
      await loyaltyToken.connect(admin).setRegistryAddress(admin.address);
      const maxU96 = 2n ** 96n - 1n;
      await loyaltyToken.connect(admin).mint(customer.address, maxU96 + 10n, admin.address);
      await loyaltyToken.connect(admin).setRegistryAddress(await partnerRegistry.getAddress());

      await partnerRegistry.connect(partnerB).redeemPoints(customer.address, partnerA.address, maxU96);
      await expect(
        partnerRegistry.connect(partnerB).redeemPoints(customer.address, partnerA.address, 5n)
      ).to.be.revertedWithCustomError(partnerRegistry, "AmountOverflow");
    });
  });

  describe("3. PersonalOffers (Finite State Machine, Oracle Provenance & Deadlines)", function () {
    it("validates PersonalOffers constructor parameters", async function () {
      const PersonalOffers = await ethers.getContractFactory("PersonalOffers");
      await expect(
        PersonalOffers.deploy(
          ethers.ZeroAddress,
          await partnerRegistry.getAddress(),
          admin.address,
          oracle.address,
          MODEL_V1
        )
      ).to.be.revertedWithCustomError(personalOffers, "ZeroAddress");

      await expect(
        PersonalOffers.deploy(
          await loyaltyToken.getAddress(),
          ethers.ZeroAddress,
          admin.address,
          oracle.address,
          MODEL_V1
        )
      ).to.be.revertedWithCustomError(personalOffers, "ZeroAddress");

      await expect(
        PersonalOffers.deploy(
          await loyaltyToken.getAddress(),
          await partnerRegistry.getAddress(),
          admin.address,
          ethers.ZeroAddress,
          MODEL_V1
        )
      ).to.be.revertedWithCustomError(personalOffers, "ZeroAddress");

      await expect(
        PersonalOffers.deploy(
          await loyaltyToken.getAddress(),
          await partnerRegistry.getAddress(),
          admin.address,
          oracle.address,
          ethers.ZeroHash
        )
      ).to.be.revertedWithCustomError(personalOffers, "EmptyHashNotAllowed");
    });

    it("allows owner to rotate oracle address and register new ML model versions", async function () {
      await expect(personalOffers.connect(admin).setOracleAddress(ethers.ZeroAddress))
        .to.be.revertedWithCustomError(personalOffers, "ZeroAddress");
      await expect(personalOffers.connect(stranger).setOracleAddress(newOracle.address))
        .to.be.revertedWithCustomError(personalOffers, "OwnableUnauthorizedAccount");

      await expect(personalOffers.connect(admin).setOracleAddress(newOracle.address))
        .to.emit(personalOffers, "OracleUpdated")
        .withArgs(oracle.address, newOracle.address);

      await expect(personalOffers.connect(admin).registerModelVersion(ethers.ZeroHash))
        .to.be.revertedWithCustomError(personalOffers, "EmptyHashNotAllowed");

      await expect(personalOffers.connect(admin).registerModelVersion(MODEL_V2))
        .to.emit(personalOffers, "ModelVersionRegistered")
        .withArgs(MODEL_V2);
      expect(await personalOffers.activeModelVersion()).to.equal(MODEL_V2);
    });

    it("stores churn score, model version, and input hash on issueOffer", async function () {
      const bonus = ethers.parseEther("100");
      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, bonus, 14, 7850, MODEL_V1, INPUT_HASH_1)
      ).to.emit(personalOffers, "OfferIssued");

      const [isActive, offer] = await personalOffers.getActiveOffer(customer.address);
      expect(isActive).to.equal(true);
      expect(offer.offerId).to.equal(1n);
      expect(offer.bonusPoints).to.equal(bonus);
      expect(offer.churnScoreBps).to.equal(7850n);
      expect(offer.status).to.equal(1n);
      expect(offer.modelVersion).to.equal(MODEL_V1);
      expect(offer.inputDataHash).to.equal(INPUT_HASH_1);
    });

    it("enforces role and domain bounds on issueOffer", async function () {
      const bonus = ethers.parseEther("100");

      await expect(
        personalOffers
          .connect(stranger)
          .issueOffer(customer.address, bonus, 14, 7850, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "OnlyOracleAllowed");

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(ethers.ZeroAddress, bonus, 14, 7850, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "ZeroAddress");

      await expect(
        personalOffers.connect(oracle).issueOffer(customer.address, 0n, 14, 7850, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "ZeroAmountNotAllowed");

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, ethers.parseEther("501"), 14, 7850, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "BonusExceedsCap");

      await expect(
        personalOffers.connect(oracle).issueOffer(customer.address, bonus, 0, 7850, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "InvalidValidityPeriod");

      await expect(
        personalOffers.connect(oracle).issueOffer(customer.address, bonus, 91, 7850, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "InvalidValidityPeriod");

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, bonus, 14, 4999, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "InvalidChurnScore");

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, bonus, 14, 10001, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "InvalidChurnScore");

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, bonus, 14, 7850, MODEL_V2, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "UnapprovedModelVersion");

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, bonus, 14, 7850, MODEL_V1, ethers.ZeroHash)
      ).to.be.revertedWithCustomError(personalOffers, "EmptyHashNotAllowed");
    });

    it("rejects all illegal FSM transitions from None, Issued, Claimed, Expired, and Cancelled", async function () {
      await expect(personalOffers.connect(customer).claimOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(0, 2);

      await expect(personalOffers.connect(stranger).expireOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(0, 3);

      await expect(personalOffers.connect(admin).cancelOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(0, 4);

      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("100"), 14, 7500, MODEL_V1, INPUT_HASH_1);

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, ethers.parseEther("100"), 14, 7500, MODEL_V1, INPUT_HASH_1)
      )
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(1, 1);

      await personalOffers.connect(customer).claimOffer(customer.address);

      await expect(personalOffers.connect(customer).claimOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(2, 2);

      await expect(personalOffers.connect(stranger).expireOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(2, 3);

      await expect(personalOffers.connect(admin).cancelOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(2, 4);
    });

    it("allows claiming by customer or active partner and rejects strangers", async function () {
      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("80"), 7, 6800, MODEL_V1, INPUT_HASH_1);

      await expect(
        personalOffers.connect(stranger).claimOffer(customer.address)
      ).to.be.revertedWithCustomError(personalOffers, "UnauthorizedClaimCaller");

      await expect(personalOffers.connect(partnerA).claimOffer(customer.address))
        .to.emit(personalOffers, "OfferClaimed")
        .withArgs(1n, customer.address, ethers.parseEther("80"));

      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("80"));
    });

    it("handles deadline expiration via time travel and allows subsequent offer re-issuance", async function () {
      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("100"), 14, 8200, MODEL_V1, INPUT_HASH_1);

      await expect(personalOffers.connect(stranger).expireOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "OfferNotYetExpired");

      await time.increase(14 * ONE_DAY + 1);

      const [isActiveAfterDeadline] = await personalOffers.getActiveOffer(customer.address);
      expect(isActiveAfterDeadline).to.equal(false);

      await expect(personalOffers.connect(customer).claimOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "OfferDeadlinePassed");

      await expect(personalOffers.connect(stranger).expireOffer(customer.address))
        .to.emit(personalOffers, "OfferExpiredEvent")
        .withArgs(1n, customer.address);

      await expect(personalOffers.connect(customer).claimOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(3, 2);

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, ethers.parseEther("120"), 10, 8800, MODEL_V1, INPUT_HASH_1)
      ).to.emit(personalOffers, "OfferIssued");
    });

    it("supports emergency pause and administrative cancellation of active offers", async function () {
      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("100"), 14, 8000, MODEL_V1, INPUT_HASH_1);

      await personalOffers.connect(admin).pause();
      await expect(personalOffers.connect(customer).claimOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "EnforcedPause");

      await expect(personalOffers.connect(admin).cancelOffer(customer.address))
        .to.emit(personalOffers, "OfferCancelled")
        .withArgs(1n, customer.address);

      await personalOffers.connect(admin).unpause();
      await expect(personalOffers.connect(customer).claimOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(4, 2);
    });

    it("reads stored offer structure directly via getOffer before and after issuance", async function () {
      const emptyOffer = await personalOffers.getOffer(customer.address);
      expect(emptyOffer.status).to.equal(0n);

      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("75"), 10, 7100, MODEL_V1, INPUT_HASH_1);

      const stored = await personalOffers.getOffer(customer.address);
      expect(stored.status).to.equal(1n);
      expect(stored.bonusPoints).to.equal(ethers.parseEther("75"));
      expect(stored.churnScoreBps).to.equal(7100n);
    });

    it("rejects admin actions on PersonalOffers from non-owner accounts", async function () {
      await expect(
        personalOffers.connect(stranger).registerModelVersion(MODEL_V2)
      ).to.be.revertedWithCustomError(personalOffers, "OwnableUnauthorizedAccount");
      await expect(
        personalOffers.connect(stranger).cancelOffer(customer.address)
      ).to.be.revertedWithCustomError(personalOffers, "OwnableUnauthorizedAccount");
      await expect(personalOffers.connect(stranger).pause()).to.be.revertedWithCustomError(
        personalOffers,
        "OwnableUnauthorizedAccount"
      );
      await personalOffers.connect(admin).pause();
      await expect(personalOffers.connect(stranger).unpause()).to.be.revertedWithCustomError(
        personalOffers,
        "OwnableUnauthorizedAccount"
      );
    });

    it("blocks issueOffer, expireOffer, and recordSnapshot while PersonalOffers is paused", async function () {
      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("50"), 1, 6000, MODEL_V1, INPUT_HASH_1);
      await time.increase(2 * ONE_DAY);

      await personalOffers.connect(admin).pause();
      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer2.address, ethers.parseEther("50"), 7, 6000, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "EnforcedPause");
      await expect(personalOffers.connect(admin).expireOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "EnforcedPause");
      await expect(
        personalOffers.connect(oracle).recordSnapshot(1, SNAPSHOT_HASH_1, 5, "uri")
      ).to.be.revertedWithCustomError(personalOffers, "EnforcedPause");
    });

    it("rejects terminal cross-transitions between Expired and Cancelled states", async function () {
      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("50"), 1, 6000, MODEL_V1, INPUT_HASH_1);
      await time.increase(2 * ONE_DAY);
      await personalOffers.connect(stranger).expireOffer(customer.address);

      await expect(personalOffers.connect(stranger).expireOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(3, 3);
      await expect(personalOffers.connect(admin).cancelOffer(customer.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(3, 4);

      await personalOffers
        .connect(oracle)
        .issueOffer(customer2.address, ethers.parseEther("50"), 7, 6000, MODEL_V1, INPUT_HASH_1);
      await personalOffers.connect(admin).cancelOffer(customer2.address);
      await expect(personalOffers.connect(stranger).expireOffer(customer2.address))
        .to.be.revertedWithCustomError(personalOffers, "InvalidStateTransition")
        .withArgs(4, 3);
    });
  });

  describe("4. Off-chain Storage Snapshot Commitment & Integrity Verification", function () {
    it("commits batch snapshot hash from oracle and verifies genuine vs tampered hashes", async function () {
      await expect(
        personalOffers
          .connect(oracle)
          .recordSnapshot(1, SNAPSHOT_HASH_1, 5, "sqlite://data/loyalty_offchain.db#batch=1")
      )
        .to.emit(personalOffers, "SnapshotRecorded")
        .withArgs(1n, SNAPSHOT_HASH_1, 5, "sqlite://data/loyalty_offchain.db#batch=1");

      expect(await personalOffers.verifySnapshotIntegrity(1, SNAPSHOT_HASH_1)).to.equal(true);
      expect(await personalOffers.verifySnapshotIntegrity(1, TAMPERED_HASH_1)).to.equal(false);
    });

    it("rejects unauthorized, empty, duplicate, or missing snapshot queries", async function () {
      await expect(
        personalOffers.connect(stranger).recordSnapshot(1, SNAPSHOT_HASH_1, 5, "uri")
      ).to.be.revertedWithCustomError(personalOffers, "OnlyOracleAllowed");

      await expect(
        personalOffers.connect(oracle).recordSnapshot(1, ethers.ZeroHash, 5, "uri")
      ).to.be.revertedWithCustomError(personalOffers, "EmptyHashNotAllowed");

      await expect(
        personalOffers.connect(oracle).recordSnapshot(1, SNAPSHOT_HASH_1, 0, "uri")
      ).to.be.revertedWithCustomError(personalOffers, "ZeroAmountNotAllowed");

      await personalOffers.connect(oracle).recordSnapshot(1, SNAPSHOT_HASH_1, 5, "uri");

      await expect(
        personalOffers.connect(oracle).recordSnapshot(1, SNAPSHOT_HASH_1, 5, "uri")
      ).to.be.revertedWithCustomError(personalOffers, "SnapshotAlreadyRecorded");

      await expect(
        personalOffers.verifySnapshotIntegrity(999, SNAPSHOT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "SnapshotNotFound");
    });
  });

  describe("5. End-to-End Coalition Scenarios (Integration)", function () {
    it("executes full defense scenario: Partner A purchase -> Churn Offer -> Partner B redeem -> Settlement", async function () {
      await personalOffers
        .connect(oracle)
        .recordSnapshot(1, SNAPSHOT_HASH_1, 5, "sqlite://data/loyalty_offchain.db#batch=1");
      expect(await personalOffers.verifySnapshotIntegrity(1, SNAPSHOT_HASH_1)).to.equal(true);

      await partnerRegistry.connect(partnerA).rewardCustomer(customer.address, ethers.parseEther("500"));
      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("50"));

      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("100"), 14, 7850, MODEL_V1, INPUT_HASH_1);

      await personalOffers.connect(customer).claimOffer(customer.address);
      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("150"));

      await partnerRegistry
        .connect(partnerB)
        .redeemPoints(customer.address, partnerA.address, ethers.parseEther("120"));
      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(ethers.parseEther("30"));
      expect(await partnerRegistry.getDebt(partnerA.address, partnerB.address)).to.equal(
        ethers.parseEther("120")
      );

      await partnerRegistry.connect(partnerA).settleDebt(partnerB.address, ethers.parseEther("120"));
      expect(await partnerRegistry.getDebt(partnerA.address, partnerB.address)).to.equal(0n);
    });

    it("mitigates a compromised oracle key via cap, emergency pause, key rotation, and offer cancellation", async function () {
      await partnerRegistry.connect(partnerA).rewardCustomer(customer2.address, ethers.parseEther("200"));

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer.address, ethers.parseEther("10000"), 14, 9900, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "BonusExceedsCap");

      await personalOffers
        .connect(oracle)
        .issueOffer(customer.address, ethers.parseEther("500"), 14, 9900, MODEL_V1, INPUT_HASH_1);

      await personalOffers.connect(admin).pause();
      await loyaltyToken.connect(admin).pause();
      await personalOffers.connect(admin).setOracleAddress(newOracle.address);
      await loyaltyToken.connect(admin).setOracleAddress(newOracle.address);
      await personalOffers.connect(admin).cancelOffer(customer.address);
      await personalOffers.connect(admin).unpause();
      await loyaltyToken.connect(admin).unpause();

      await expect(
        personalOffers
          .connect(oracle)
          .issueOffer(customer2.address, ethers.parseEther("100"), 14, 8000, MODEL_V1, INPUT_HASH_1)
      ).to.be.revertedWithCustomError(personalOffers, "OnlyOracleAllowed");

      await expect(
        loyaltyToken.connect(oracle).burnExpired(customer2.address, ethers.parseEther("5"))
      ).to.be.revertedWithCustomError(loyaltyToken, "UnauthorizedCaller");

      expect(await loyaltyToken.balanceOf(customer.address)).to.equal(0n);
    });
  });
});
