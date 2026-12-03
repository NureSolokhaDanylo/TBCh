require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config();

const SEPOLIA_RPC_URL =
  process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com";

const accounts = [];
if (process.env.ADMIN_PRIVATE_KEY || process.env.PRIVATE_KEY) {
  const rawAdmin = (process.env.ADMIN_PRIVATE_KEY || process.env.PRIVATE_KEY).trim();
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(rawAdmin) && !/^0x0+1$/.test(rawAdmin)) {
    accounts.push(rawAdmin.startsWith("0x") ? rawAdmin : `0x${rawAdmin}`);
  }
}
if (process.env.ORACLE_PRIVATE_KEY) {
  const rawOracle = process.env.ORACLE_PRIVATE_KEY.trim();
  if (/^(0x)?[0-9a-fA-F]{64}$/.test(rawOracle) && !/^0x0+2$/.test(rawOracle)) {
    const formatted = rawOracle.startsWith("0x") ? rawOracle : `0x${rawOracle}`;
    if (!accounts.includes(formatted)) {
      accounts.push(formatted);
    }
  }
}

const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY || "empty";

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      evmVersion: "paris",
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    localhost: {
      url: process.env.RPC_URL || "http://127.0.0.1:8545",
      chainId: 31337,
    },
    sepolia: {
      url: SEPOLIA_RPC_URL,
      accounts,
      chainId: 11155111,
    },
  },
  etherscan: {
    apiKey: {
      sepolia: ETHERSCAN_API_KEY,
    },
    customChains: [
      {
        network: "sepolia",
        chainId: 11155111,
        urls: {
          apiURL: "https://eth-sepolia.blockscout.com/api",
          browserURL: "https://eth-sepolia.blockscout.com",
        },
      },
    ],
  },
  sourcify: {
    enabled: true,
  },
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
    currency: "USD",
    noColors: true,
  },
};
