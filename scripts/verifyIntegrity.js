const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { seedSystem } = require("./seed");

function sha256File(filePath) {
  const bytes = fs.readFileSync(filePath);
  return "0x" + crypto.createHash("sha256").update(bytes).digest("hex");
}

async function verifyOffchainIntegrity(existingCtx = null) {
  const ctx = existingCtx || (await seedSystem());
  const { personalOffers } = ctx;

  const genuinePath = path.join(__dirname, "..", "data", "rfm_snapshot_batch1.json");
  const tamperedPath = path.join(__dirname, "..", "data", "rfm_snapshot_batch1_tampered.json");

  const genuineHash = sha256File(genuinePath);
  const tamperedHash = sha256File(tamperedPath);

  const onChainRecord = await personalOffers.snapshots(1);
  const genuineValid = await personalOffers.verifySnapshotIntegrity(1, genuineHash);
  const tamperedValid = await personalOffers.verifySnapshotIntegrity(1, tamperedHash);

  console.log("\n==================================================================");
  console.log("  OFF-CHAIN STORAGE INTEGRITY CHECK (SQLite / JSON Snapshot #1)");
  console.log("==================================================================");
  console.log(`Storage URI:      ${onChainRecord.storageUri}`);
  console.log(`On-chain Hash:    ${onChainRecord.dataHash}`);
  console.log("------------------------------------------------------------------");
  console.log(`[CASE 1] Genuine file:  data/rfm_snapshot_batch1.json`);
  console.log(`         Computed Hash: ${genuineHash}`);
  console.log(`         Contract Check: ${genuineValid ? "PASS (INTEGRITY VERIFIED)" : "FAIL"}`);
  console.log("------------------------------------------------------------------");
  console.log(`[CASE 2] Tampered file: data/rfm_snapshot_batch1_tampered.json`);
  console.log(`         Computed Hash: ${tamperedHash}`);
  console.log(
    `         Contract Check: ${tamperedValid ? "PASS" : "FAIL (TAMPERING DETECTED - REJECTED)"}`
  );
  console.log("==================================================================\n");

  if (!genuineValid || tamperedValid) {
    throw new Error("Integrity verification invariant violated!");
  }

  return { genuineHash, tamperedHash, genuineValid, tamperedValid };
}

if (require.main === module) {
  verifyOffchainIntegrity()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { verifyOffchainIntegrity };
