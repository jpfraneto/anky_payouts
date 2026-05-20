// ✨ Distribute Clanker Rewards Script ✨
// This script distributes claimed clanker rewards to writers

import fs from "fs";
import { createPublicClient, createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base, baseSepolia } from "viem/chains";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

// ============= Configuration =============
const USE_MAINNET = process.env.NETWORK_ID === "base-mainnet";
const CHAIN = USE_MAINNET ? base : baseSepolia;
const RPC_URL = USE_MAINNET
  ? "https://mainnet.base.org"
  : "https://sepolia.base.org";
const EXPLORER_URL = `https://${USE_MAINNET ? "" : "sepolia."}basescan.org/tx/`;

// File paths
const CLAIMS_FILE = "claim_results.json";
const OUTPUT_FILE = "distribution_results.json";

// WETH address
const WETH_ADDRESS = USE_MAINNET
  ? "0x4200000000000000000000000000000000000006" // Base Mainnet WETH
  : "0x4200000000000000000000000000000000000006"; // Base Sepolia WETH

// ABIs
const ERC20_TRANSFER_ABI = [
  {
    inputs: [
      {
        name: "to",
        type: "address",
      },
      {
        name: "amount",
        type: "uint256",
      },
    ],
    name: "transfer",
    type: "function",
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
];

// ============= Helper Functions =============

/**
 * Read claim results from the JSON file
 */
function readClaimResults() {
  try {
    const data = fs.readFileSync(CLAIMS_FILE, "utf8");
    return JSON.parse(data);
  } catch (error) {
    console.error(`❌ Error reading claim results from ${CLAIMS_FILE}:`, error);
    return [];
  }
}

/**
 * Set up wallet and clients
 */
function setupWallet() {
  if (!process.env.PRIVATE_KEY) {
    throw new Error("❌ PRIVATE_KEY environment variable is required");
  }

  // Convert the private key to an account
  const account = privateKeyToAccount(process.env.PRIVATE_KEY);

  // Create the public client
  const publicClient = createPublicClient({
    chain: CHAIN,
    transport: http(RPC_URL),
  });

  // Create the wallet client
  const walletClient = createWalletClient({
    account,
    chain: CHAIN,
    transport: http(RPC_URL),
  });

  return { account, publicClient, walletClient };
}

/**
 * Group claims by writer address
 */
function groupClaimsByWriter(claims) {
  // Filter for successful claims with token amounts
  const validClaims = claims.filter(
    (claim) =>
      claim.success &&
      claim.writerAddress &&
      ((claim.tokenAmount && BigInt(claim.tokenAmount) > BigInt(0)) ||
        (claim.wethAmount && BigInt(claim.wethAmount) > BigInt(0)))
  );

  // Group by writer address
  const groups = {};

  validClaims.forEach((claim) => {
    const address = claim.writerAddress;

    if (!groups[address]) {
      groups[address] = {
        writerAddress: address,
        writerFid: claim.writerFid,
        writerUsername: claim.writerUsername,
        tokens: [],
        wethAmount: BigInt(0),
      };
    }

    // Add token information if tokenAmount > 0
    if (claim.tokenAmount && BigInt(claim.tokenAmount) > BigInt(0)) {
      groups[address].tokens.push({
        tokenAddress: claim.tokenAddress,
        tokenTicker: claim.tokenTicker,
        tokenName: claim.tokenName,
        amount: claim.tokenAmount,
      });
    }

    // Add WETH amount
    if (claim.wethAmount && BigInt(claim.wethAmount) > BigInt(0)) {
      groups[address].wethAmount += BigInt(claim.wethAmount);
    }
  });

  return Object.values(groups);
}

/**
 * Distribute token to a recipient
 */
async function distributeToken(
  tokenInfo,
  recipientAddress,
  { publicClient, walletClient, account }
) {
  console.log(
    `\n🔄 Distributing ${tokenInfo.tokenTicker || "Unknown"} (${
      tokenInfo.tokenAddress
    })...`
  );
  console.log(`   To: ${recipientAddress}`);
  console.log(`   Amount: ${tokenInfo.amount}`);

  try {
    // Simulate the transaction
    const { request } = await publicClient.simulateContract({
      address: tokenInfo.tokenAddress,
      abi: ERC20_TRANSFER_ABI,
      functionName: "transfer",
      args: [recipientAddress, BigInt(tokenInfo.amount)],
      account,
    });

    // Execute the transaction
    const txHash = await walletClient.writeContract(request);
    console.log(`✅ Transaction sent! Hash: ${txHash}`);
    console.log(`🔗 Explorer Link: ${EXPLORER_URL}${txHash}`);

    // Wait for the transaction receipt
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
    });

    return {
      tokenAddress: tokenInfo.tokenAddress,
      tokenTicker: tokenInfo.tokenTicker,
      tokenName: tokenInfo.tokenName,
      recipientAddress,
      amount: tokenInfo.amount,
      txHash,
      explorerLink: `${EXPLORER_URL}${txHash}`,
      timestamp: new Date().toISOString(),
      success: true,
    };
  } catch (error) {
    console.error(`❌ Error distributing token:`, error);
    return {
      tokenAddress: tokenInfo.tokenAddress,
      tokenTicker: tokenInfo.tokenTicker,
      tokenName: tokenInfo.tokenName,
      recipientAddress,
      amount: tokenInfo.amount,
      timestamp: new Date().toISOString(),
      success: false,
      error: error.message,
    };
  }
}

/**
 * Distribute WETH to a recipient
 */
async function distributeWeth(
  amount,
  recipientAddress,
  { publicClient, walletClient, account }
) {
  console.log(`\n🔄 Distributing WETH...`);
  console.log(`   To: ${recipientAddress}`);
  console.log(`   Amount: ${amount}`);

  try {
    // Simulate the transaction
    const { request } = await publicClient.simulateContract({
      address: WETH_ADDRESS,
      abi: ERC20_TRANSFER_ABI,
      functionName: "transfer",
      args: [recipientAddress, BigInt(amount)],
      account,
    });

    // Execute the transaction
    const txHash = await walletClient.writeContract(request);
    console.log(`✅ Transaction sent! Hash: ${txHash}`);
    console.log(`🔗 Explorer Link: ${EXPLORER_URL}${txHash}`);

    // Wait for the transaction receipt
    const receipt = await publicClient.waitForTransactionReceipt({
      hash: txHash,
    });

    return {
      tokenAddress: WETH_ADDRESS,
      tokenTicker: "WETH",
      tokenName: "Wrapped Ether",
      recipientAddress,
      amount: amount.toString(),
      txHash,
      explorerLink: `${EXPLORER_URL}${txHash}`,
      timestamp: new Date().toISOString(),
      success: true,
    };
  } catch (error) {
    console.error(`❌ Error distributing WETH:`, error);
    return {
      tokenAddress: WETH_ADDRESS,
      tokenTicker: "WETH",
      tokenName: "Wrapped Ether",
      recipientAddress,
      amount: amount.toString(),
      timestamp: new Date().toISOString(),
      success: false,
      error: error.message,
    };
  }
}

/**
 * Process distributions for a writer
 */
async function processWriterDistributions(writerData, wallet, existingResults) {
  const { writerAddress, writerFid, writerUsername, tokens, wethAmount } =
    writerData;
  console.log(
    `\n🧑‍💻 Processing distributions for writer: ${
      writerUsername || writerFid || writerAddress
    }`
  );
  console.log(`   FID: ${writerFid || "Unknown"}`);
  console.log(`   Address: ${writerAddress}`);
  console.log(`   Tokens to distribute: ${tokens.length}`);
  console.log(`   WETH to distribute: ${wethAmount.toString()}`);

  const results = [];

  // Distribute each token
  for (const token of tokens) {
    // Check if this token has already been distributed
    const alreadyDistributed = existingResults.some(
      (r) =>
        r.success &&
        r.tokenAddress === token.tokenAddress &&
        r.recipientAddress === writerAddress
    );

    if (alreadyDistributed) {
      console.log(
        `⏭️ Skipping already distributed token: ${
          token.tokenTicker || token.tokenAddress
        }`
      );
      continue;
    }

    try {
      const result = await distributeToken(token, writerAddress, wallet);
      results.push(result);

      // Update existing results file
      fs.writeFileSync(
        OUTPUT_FILE,
        JSON.stringify([...existingResults, ...results], null, 2)
      );

      // Small delay between transactions
      await new Promise((resolve) => setTimeout(resolve, 1000));
    } catch (error) {
      console.error(`❌ Unhandled error distributing token:`, error);
    }
  }

  // Distribute WETH if any
  if (wethAmount > BigInt(0)) {
    // Check if WETH has already been distributed to this writer
    const alreadyDistributedWeth = existingResults.some(
      (r) =>
        r.success &&
        r.tokenAddress === WETH_ADDRESS &&
        r.recipientAddress === writerAddress
    );

    if (alreadyDistributedWeth) {
      console.log(`⏭️ Skipping already distributed WETH`);
    } else {
      try {
        const result = await distributeWeth(wethAmount, writerAddress, wallet);
        results.push(result);

        // Update existing results file
        fs.writeFileSync(
          OUTPUT_FILE,
          JSON.stringify([...existingResults, ...results], null, 2)
        );
      } catch (error) {
        console.error(`❌ Unhandled error distributing WETH:`, error);
      }
    }
  }

  return results;
}

// ============= Main Function =============

async function main() {
  console.log("🚀 Starting Clanker Rewards Distribution Process");
  console.log(`Network: ${USE_MAINNET ? "Base Mainnet" : "Base Sepolia"}`);
  console.log(`WETH Address: ${WETH_ADDRESS}`);

  try {
    // Read claim results
    console.log(`\n📂 Reading claim results from ${CLAIMS_FILE}...`);
    const claimResults = readClaimResults();
    console.log(`✅ Loaded ${claimResults.length} claim results`);

    // Filter successful claims
    const successfulClaims = claimResults.filter((r) => r.success);
    console.log(`✅ Found ${successfulClaims.length} successful claims`);

    // Check if we have any existing distribution results
    let existingResults = [];
    if (fs.existsSync(OUTPUT_FILE)) {
      try {
        const data = fs.readFileSync(OUTPUT_FILE, "utf8");
        existingResults = JSON.parse(data);
        console.log(
          `✅ Loaded ${existingResults.length} existing distribution results`
        );
      } catch (error) {
        console.error(
          `❌ Error loading existing distribution results, starting fresh:`,
          error
        );
      }
    }

    // Set up wallet
    console.log("\n🔐 Setting up wallet...");
    const wallet = setupWallet();
    console.log(`✅ Wallet configured for address: ${wallet.account.address}`);

    // Group claims by writer
    console.log("\n🔄 Grouping claims by writer...");
    const writerGroups = groupClaimsByWriter(successfulClaims);
    console.log(`✅ Grouped into ${writerGroups.length} writer groups`);

    // Calculate total WETH to distribute
    const totalWeth = writerGroups.reduce(
      (sum, group) => sum + group.wethAmount,
      BigInt(0)
    );
    console.log(`💰 Total WETH to distribute: ${totalWeth.toString()}`);

    // Calculate total tokens to distribute
    const totalTokens = writerGroups.reduce(
      (sum, group) => sum + group.tokens.length,
      0
    );
    console.log(`🪙 Total tokens to distribute: ${totalTokens}`);

    // Process distributions for each writer
    console.log("\n🚚 Processing distributions...");
    const allResults = [...existingResults];

    for (let i = 0; i < writerGroups.length; i++) {
      console.log(
        `\n⏱️ Processing writer ${i + 1} of ${writerGroups.length}...`
      );
      const group = writerGroups[i];

      const results = await processWriterDistributions(
        group,
        wallet,
        allResults
      );
      allResults.push(...results);

      // Add a delay between writers
      if (i < writerGroups.length - 1) {
        console.log(`⏱️ Waiting before processing next writer...`);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }

    // Save final results
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allResults, null, 2));

    // Print summary
    const successCount = allResults.filter((r) => r.success).length;
    console.log(`\n✨ Distribution process complete!`);
    console.log(
      `✅ Successfully distributed ${successCount} out of ${allResults.length} total distributions`
    );
    console.log(`💾 Results saved to ${OUTPUT_FILE}`);
  } catch (error) {
    console.error("❌ Error in main process:", error);
  }
}

// Execute the script
main().catch(console.error);
