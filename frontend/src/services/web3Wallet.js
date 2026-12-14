import { BrowserProvider, Contract, keccak256, parseEther, toUtf8Bytes } from "ethers";

const ENV = (typeof import.meta !== "undefined" && import.meta.env) || {};

export const POLYGON_AMOY_CHAIN_ID = 80002;
export const POLYGON_AMOY_HEX = "0x13882";

const POLYGON_AMOY_PARAMS = {
  chainId: POLYGON_AMOY_HEX,
  chainName: "Polygon Amoy Testnet",
  nativeCurrency: {
    name: "POL",
    symbol: "POL",
    decimals: 18
  },
  rpcUrls: ["https://rpc-amoy.polygon.technology/"],
  blockExplorerUrls: ["https://amoy.polygonscan.com/"]
};

const FYNDER_ESCROW_ABI = [
  "function lockBounty(bytes32 itemId) payable",
  "function releaseBounty(bytes32 itemId, address finder, bytes32 handoverHash)",
  "function refundBounty(bytes32 itemId)",
  "function bounties(bytes32 itemId) view returns (address owner, address finder, uint256 amount, uint256 expiresAt, bytes32 handoverHash, bool released, bool refunded)"
];

export function hasBrowserWallet() {
  return typeof window !== "undefined" && Boolean(window.ethereum);
}

function getContractAddress() {
  return (ENV.VITE_ESCROW_CONTRACT_ADDRESS || "").trim();
}

function inrToTestnetPol(amountInr) {
  const numeric = Number(amountInr);
  const safeInr = Number.isFinite(numeric) && numeric > 0 ? numeric : 100;
  // Demo testnet conversion: ₹100 -> 0.001 POL
  return Math.max(0.0001, safeInr * 0.00001).toFixed(6);
}

async function ensurePolygonAmoyNetwork() {
  if (!hasBrowserWallet()) return false;
  try {
    await window.ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: POLYGON_AMOY_HEX }]
    });
    return true;
  } catch (err) {
    if (err?.code === 4902) {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [POLYGON_AMOY_PARAMS]
      });
      return true;
    }
    throw err;
  }
}

export async function getWalletState() {
  const contractAddress = getContractAddress();
  const walletAvailable = hasBrowserWallet();

  if (!walletAvailable) {
    return {
      mode: "sandbox_fallback",
      hasWallet: false,
      hasContract: Boolean(contractAddress),
      contractAddress: contractAddress || null,
      address: null,
      chainId: null,
      targetChainId: POLYGON_AMOY_CHAIN_ID,
      isPolygonAmoy: false
    };
  }

  try {
    const [accounts, chainHex] = await Promise.all([
      window.ethereum.request({ method: "eth_accounts" }),
      window.ethereum.request({ method: "eth_chainId" })
    ]);
    const address = Array.isArray(accounts) && accounts.length > 0 ? accounts[0] : null;
    const chainId = chainHex ? Number.parseInt(chainHex, 16) : null;
    const isPolygonAmoy = chainId === POLYGON_AMOY_CHAIN_ID;

    return {
      mode: address && contractAddress && isPolygonAmoy ? "polygon_amoy" : "sandbox_fallback",
      hasWallet: true,
      hasContract: Boolean(contractAddress),
      contractAddress: contractAddress || null,
      address,
      chainId,
      targetChainId: POLYGON_AMOY_CHAIN_ID,
      isPolygonAmoy
    };
  } catch {
    return {
      mode: "sandbox_fallback",
      hasWallet: true,
      hasContract: Boolean(contractAddress),
      contractAddress: contractAddress || null,
      address: null,
      chainId: null,
      targetChainId: POLYGON_AMOY_CHAIN_ID,
      isPolygonAmoy: false
    };
  }
}

export async function connectPolygonWallet() {
  const contractAddress = getContractAddress();
  if (!hasBrowserWallet()) {
    return {
      mode: "sandbox_fallback",
      connected: false,
      reason: "no_browser_wallet",
      address: null,
      chainId: null,
      contractAddress: contractAddress || null
    };
  }

  const provider = new BrowserProvider(window.ethereum);
  const accounts = await provider.send("eth_requestAccounts", []);
  await ensurePolygonAmoyNetwork();
  const network = await provider.getNetwork();
  const chainId = Number(network.chainId);

  return {
    mode: contractAddress ? "polygon_amoy" : "sandbox_fallback",
    connected: true,
    address: accounts[0] || null,
    chainId,
    isPolygonAmoy: chainId === POLYGON_AMOY_CHAIN_ID,
    contractAddress: contractAddress || null
  };
}

export async function lockBountyOnChain({ itemId, finderAddress, amountInr }) {
  const contractAddress = getContractAddress();
  const itemHash = keccak256(toUtf8Bytes(String(itemId || "fynder-item")));
  const polAmount = inrToTestnetPol(amountInr);

  if (!hasBrowserWallet() || !contractAddress) {
    return {
      mode: "sandbox_fallback",
      ok: true,
      simulated: true,
      itemId,
      finderAddress: finderAddress || null,
      amountInr,
      polAmount,
      itemHash,
      txHash: null,
      reason: !hasBrowserWallet() ? "no_browser_wallet" : "no_contract_address"
    };
  }

  await ensurePolygonAmoyNetwork();
  const provider = new BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  const contract = new Contract(contractAddress, FYNDER_ESCROW_ABI, signer);

  const tx = await contract.lockBounty(itemHash, {
    value: parseEther(polAmount)
  });
  const receipt = await tx.wait(1);

  return {
    mode: "polygon_amoy",
    ok: true,
    simulated: false,
    itemId,
    finderAddress: finderAddress || null,
    amountInr,
    polAmount,
    itemHash,
    txHash: receipt?.hash || tx.hash,
    explorerUrl: `https://amoy.polygonscan.com/tx/${receipt?.hash || tx.hash}`
  };
}

export async function releaseBountyOnChain({ itemId, finderAddress, handoverCode }) {
  const contractAddress = getContractAddress();
  const itemHash = keccak256(toUtf8Bytes(String(itemId || "fynder-item")));
  const handoverHash = keccak256(toUtf8Bytes(String(handoverCode || "FYNDER-HANDOVER")));

  if (!hasBrowserWallet() || !contractAddress || !finderAddress) {
    return {
      mode: "sandbox_fallback",
      ok: true,
      simulated: true,
      itemId,
      finderAddress: finderAddress || null,
      itemHash,
      handoverHash,
      txHash: null,
      reason: !hasBrowserWallet()
        ? "no_browser_wallet"
        : !contractAddress
          ? "no_contract_address"
          : "missing_finder_address"
    };
  }

  await ensurePolygonAmoyNetwork();
  const provider = new BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  const contract = new Contract(contractAddress, FYNDER_ESCROW_ABI, signer);

  const tx = await contract.releaseBounty(itemHash, finderAddress, handoverHash);
  const receipt = await tx.wait(1);

  return {
    mode: "polygon_amoy",
    ok: true,
    simulated: false,
    itemId,
    finderAddress,
    itemHash,
    handoverHash,
    txHash: receipt?.hash || tx.hash,
    explorerUrl: `https://amoy.polygonscan.com/tx/${receipt?.hash || tx.hash}`
  };
}
