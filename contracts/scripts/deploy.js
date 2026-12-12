const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const configuredWallet = process.env.PLATFORM_WALLET_ADDRESS;
  const hasValidWallet =
    configuredWallet &&
    hre.ethers.isAddress(configuredWallet) &&
    configuredWallet !== hre.ethers.ZeroAddress;
  const platformWallet = hasValidWallet ? configuredWallet : deployer.address;

  if (
    hre.network.name !== "hardhat" &&
    hre.network.name !== "localhost" &&
    platformWallet.toLowerCase() === "0x000000000000000000000000000000000000dead"
  ) {
    console.warn(
      "WARNING: PLATFORM_WALLET_ADDRESS is set to the 0x...dEaD placeholder on a live network."
    );
  }

  console.log("Deploying FynderEscrow with account:", deployer.address);
  console.log("Platform fee wallet (15%):", platformWallet);

  const FynderEscrow = await hre.ethers.getContractFactory("FynderEscrow");
  const escrow = await FynderEscrow.deploy(platformWallet);
  await escrow.waitForDeployment();

  const address = await escrow.getAddress();
  console.log("FynderEscrow deployed to:", address);
  console.log("Network:", hre.network.name);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
