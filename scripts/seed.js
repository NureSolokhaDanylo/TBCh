const { ethers } = require("hardhat");
const { execFileSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { deploySystem } = require("./deploy");

function ensureOffchainSnapshot() {
  const pyScript = path.join(__dirname, "..", "oracle", "offchain_storage.py");
  const snapshotPath = path.join(__dirname, "..", "data", "rfm_snapshot_batch1.json");
  const tamperedPath = path.join(__dirname, "..", "data", "rfm_snapshot_batch1_tampered.json");
  const dbPath = path.join(__dirname, "..", "data", "loyalty_offchain.db");
  if (!fs.existsSync(snapshotPath) || !fs.existsSync(tamperedPath) || !fs.existsSync(dbPath)) {
    execFileSync("python", [pyScript], { stdio: "inherit" });
  }
  const rawBytes = fs.readFileSync(snapshotPath);
  const snapshotHash = "0x" + crypto.createHash("sha256").update(rawBytes).digest("hex");
  const parsed = JSON.parse(rawBytes.toString("utf8"));
  return { snapshotPath, snapshotHash, parsed };
}

async function loadOrDeploy() {
  const addrFile = path.join(__dirname, "..", "deployedAddresses.json");
  const network = await ethers.provider.getNetwork();
  if (fs.existsSync(addrFile) && Number(network.chainId) !== 31337) {
    const info = JSON.parse(fs.readFileSync(addrFile, "utf8"));
    return {
      loyaltyToken: await ethers.getContractAt("LoyaltyToken", info.contracts.LoyaltyToken),
      partnerRegistry: await ethers.getContractAt("PartnerRegistry", info.contracts.PartnerRegistry),
      personalOffers: await ethers.getContractAt("PersonalOffers", info.contracts.PersonalOffers),
      deploymentInfo: info,
      signers: await ethers.getSigners(),
    };
  }
  if (fs.existsSync(addrFile)) {
    const info = JSON.parse(fs.readFileSync(addrFile, "utf8"));
    const code = await ethers.provider.getCode(info.contracts.PartnerRegistry);
    if (code && code !== "0x") {
      return {
        loyaltyToken: await ethers.getContractAt("LoyaltyToken", info.contracts.LoyaltyToken),
        partnerRegistry: await ethers.getContractAt("PartnerRegistry", info.contracts.PartnerRegistry),
        personalOffers: await ethers.getContractAt("PersonalOffers", info.contracts.PersonalOffers),
        deploymentInfo: info,
        signers: await ethers.getSigners(),
      };
    }
  }
  return deploySystem();
}

async function seedSystem(existingCtx = null) {
  const ctx = existingCtx || (await loadOrDeploy());
  const { partnerRegistry, personalOffers, signers } = ctx;
  const admin = signers[0];
  const oracle = signers.length > 1 ? signers[1] : admin;
  const partnerA = signers.length > 2 ? signers[2] : admin;
  const partnerB =
    signers.length > 3
      ? signers[3]
      : { address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8" };

  console.log("--- Seeding Coalition Partners & Off-chain Snapshot ---");

  if (!(await partnerRegistry.isActivePartner(partnerA.address))) {
    const txA = await partnerRegistry.connect(admin).registerPartner(partnerA.address, "Partner-Store-A");
    await txA.wait();
    console.log(`Registered Partner A: ${partnerA.address}`);
  } else {
    console.log(`Partner A already active: ${partnerA.address}`);
  }

  if (partnerB.address.toLowerCase() !== partnerA.address.toLowerCase()) {
    if (!(await partnerRegistry.isActivePartner(partnerB.address))) {
      const txB = await partnerRegistry.connect(admin).registerPartner(partnerB.address, "Partner-Store-B");
      await txB.wait();
      console.log(`Registered Partner B: ${partnerB.address}`);
    } else {
      console.log(`Partner B already active: ${partnerB.address}`);
    }
  }

  const { snapshotHash, parsed } = ensureOffchainSnapshot();
  const snapOnChain = await personalOffers.snapshots(1);
  if (Number(snapOnChain.recordedAt) === 0) {
    const txSnap = await personalOffers
      .connect(oracle)
      .recordSnapshot(1, snapshotHash, parsed.record_count, "sqlite://data/loyalty_offchain.db#batch=1");
    const rcpt = await txSnap.wait();
    console.log(
      `Committed Snapshot #1 on-chain: hash=${snapshotHash} records=${parsed.record_count} (tx=${rcpt.hash})`
    );
  } else {
    console.log(`Snapshot #1 already committed on-chain: hash=${snapOnChain.dataHash}`);
  }

  return { ...ctx, partnerA, partnerB, snapshotHash, snapshotData: parsed };
}

if (require.main === module) {
  seedSystem()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { seedSystem, ensureOffchainSnapshot, loadOrDeploy };
