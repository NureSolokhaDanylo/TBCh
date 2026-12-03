const { ethers } = require("hardhat");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

function sha256Hex(text) {
  return "0x" + crypto.createHash("sha256").update(text, "utf8").digest("hex");
}

async function deploySystem() {
  const signers = await ethers.getSigners();
  if (signers.length === 0) {
    throw new Error("No deployer account configured. Check ADMIN_PRIVATE_KEY in .env");
  }

  const admin = signers[0];
  const oracle = signers.length > 1 ? signers[1] : admin;
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  const modelVersion = sha256Hex("churn-rf-stub-v1.0.0");

  console.log("==================================================================");
  console.log("  DEPLOYMENT: Coalition Loyalty & Churn Prediction (LR2)");
  console.log("==================================================================");
  console.log(`Network:        ${network.name} (chainId: ${chainId})`);
  console.log(`Admin (Owner):  ${admin.address}`);
  console.log(`Oracle Role:    ${oracle.address}`);
  console.log(`Model Version:  ${modelVersion}`);

  const LoyaltyToken = await ethers.getContractFactory("LoyaltyToken", admin);
  const loyaltyToken = await LoyaltyToken.deploy(admin.address, oracle.address);
  await loyaltyToken.waitForDeployment();
  const tokenAddress = await loyaltyToken.getAddress();

  const PartnerRegistry = await ethers.getContractFactory("PartnerRegistry", admin);
  const partnerRegistry = await PartnerRegistry.deploy(tokenAddress, admin.address);
  await partnerRegistry.waitForDeployment();
  const registryAddress = await partnerRegistry.getAddress();

  const PersonalOffers = await ethers.getContractFactory("PersonalOffers", admin);
  const personalOffers = await PersonalOffers.deploy(
    tokenAddress,
    registryAddress,
    admin.address,
    oracle.address,
    modelVersion
  );
  await personalOffers.waitForDeployment();
  const offersAddress = await personalOffers.getAddress();

  await (await loyaltyToken.connect(admin).setRegistryAddress(registryAddress)).wait();
  await (await loyaltyToken.connect(admin).setOffersAddress(offersAddress)).wait();

  const deploymentInfo = {
    network: { name: network.name, chainId },
    contracts: {
      LoyaltyToken: tokenAddress,
      PartnerRegistry: registryAddress,
      PersonalOffers: offersAddress,
    },
    roles: {
      admin: admin.address,
      oracle: oracle.address,
    },
    modelVersion,
    deployedAt: new Date().toISOString(),
  };

  const outPath = path.join(__dirname, "..", "deployedAddresses.json");
  fs.writeFileSync(outPath, JSON.stringify(deploymentInfo, null, 2));

  console.log("------------------------------------------------------------------");
  console.log(`LoyaltyToken:    ${tokenAddress}`);
  console.log(`PartnerRegistry: ${registryAddress}`);
  console.log(`PersonalOffers:  ${offersAddress}`);
  console.log(`Saved manifest:  ${outPath}`);

  if (chainId === 11155111) {
    console.log("\nVerification commands (Sepolia Etherscan / Blockscout):");
    console.log(`npx hardhat verify --network sepolia ${tokenAddress} "${admin.address}" "${oracle.address}"`);
    console.log(`npx hardhat verify --network sepolia ${registryAddress} "${tokenAddress}" "${admin.address}"`);
    console.log(
      `npx hardhat verify --network sepolia ${offersAddress} "${tokenAddress}" "${registryAddress}" "${admin.address}" "${oracle.address}" "${modelVersion}"`
    );
  }
  console.log("==================================================================\n");

  return { loyaltyToken, partnerRegistry, personalOffers, deploymentInfo, signers };
}

if (require.main === module) {
  deploySystem()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}

module.exports = { deploySystem, sha256Hex };
