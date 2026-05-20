// ✨ Claim Clanker Rewards Script ✨
// This script claims clanker rewards for tokens and saves the results to a JSON file

import fs from "fs";
import {
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  http,
} from "viem";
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
const INPUT_FILE = "writer_enhanced_deployments.json";
const OUTPUT_FILE = "claim_results.json";

// Contract addresses
const CLANKER_REWARDS_ADDRESS = USE_MAINNET
  ? "0x732560fa1d1A76350b1A500155BA978031B53833"
  : "0x901776E42A8286525849c67825c758ddbB1d94F7";

// Batch size for claiming
const CLAIM_BATCH_SIZE = 5;

// ABIs
const CLAIM_REWARDS_ABI = [
  {
    inputs: [
      {
        name: "token",
        type: "address",
      },
    ],
    name: "claimRewards",
    type: "function",
    outputs: [],
    stateMutability: "nonpayable",
  },
];

const CLAIMED_REWARDS_EVENT_ABI = [
  {
    anonymous: false,
    inputs: [
      {
        indexed: true,
        internalType: "address",
        name: "claimer",
        type: "address",
      },
      {
        indexed: true,
        internalType: "address",
        name: "token0",
        type: "address",
      },
      {
        indexed: true,
        internalType: "address",
        name: "token1",
        type: "address",
      },
      {
        indexed: false,
        internalType: "uint256",
        name: "amount0",
        type: "uint256",
      },
      {
        indexed: false,
        internalType: "uint256",
        name: "amount1",
        type: "uint256",
      },
      {
        indexed: false,
        internalType: "uint256",
        name: "totalAmount1",
        type: "uint256",
      },
      {
        indexed: false,
        internalType: "uint256",
        name: "totalAmount0",
        type: "uint256",
      },
    ],
    name: "ClaimedRewards",
    type: "event",
  },
];

// ============= Helper Functions =============

/**
 * Read token deployments from the JSON file
 */
function readTokenDeployments() {
  try {
    const data = fs.readFileSync(INPUT_FILE, "utf8");
    return JSON.parse(data);
  } catch (error) {
    console.error(
      `❌ Error reading token deployments from ${INPUT_FILE}:`,
      error
    );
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
 * Split array into chunks
 */
function chunkArray(array, chunkSize) {
  const chunks = [];
  for (let i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Claim rewards for a token
 */
async function claimRewards(token, { publicClient, walletClient, account }) {
  console.log(
    `\n🔄 Claiming rewards for token ${token.ticker || "Unknown"} (${
      token.tokenAddress
    })...`
  );

  try {
    // First, simulate the transaction to catch any errors
    const { request } = await publicClient.simulateContract({
      address: CLANKER_REWARDS_ADDRESS,
      abi: CLAIM_REWARDS_ABI,
      functionName: "claimRewards",
      args: [token.tokenAddress],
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

    // Try to decode the ClaimedRewards event
    let claimArgs;
    try {
      const claimedEvent = receipt.logs
        .map((log) => {
          try {
            return decodeEventLog({
              abi: CLAIMED_REWARDS_EVENT_ABI,
              data: log.data,
              topics: log.topics,
            });
          } catch (e) {
            return null;
          }
        })
        .find((e) => e && e.eventName === "ClaimedRewards");

      claimArgs = claimedEvent?.args;
    } catch (err) {
      console.error("❌ Error decoding event logs:", err);
    }

    // Extract the claimed amounts
    const tokenAmount = claimArgs?.amount0 || BigInt(0);
    const wethAmount = claimArgs?.amount1 || BigInt(0);

    // Format the summary
    const result = {
      tokenAddress: token.tokenAddress,
      tokenTicker: token.ticker,
      tokenName: token.tokenName,
      writerFid: token.writerFid,
      writerAddress: token.writerAddress,
      writerUsername: token.writerUsername,
      txHash,
      explorerLink: `${EXPLORER_URL}${txHash}`,
      tokenAmount: tokenAmount.toString(),
      wethAmount: wethAmount.toString(),
      timestamp: new Date().toISOString(),
      success: true,
    };

    console.log("\n📊 Claim Summary:");
    console.log(`Token: ${token.ticker || "Unknown"}`);
    console.log(`Token Amount Claimed: ${tokenAmount.toString()}`);
    console.log(`WETH Amount Claimed: ${wethAmount.toString()}`);

    return result;
  } catch (error) {
    console.error(
      `❌ Error claiming rewards for ${token.ticker || "Unknown"}:`,
      error
    );
    return {
      tokenAddress: token.tokenAddress,
      tokenTicker: token.ticker,
      tokenName: token.tokenName,
      writerFid: token.writerFid,
      writerAddress: token.writerAddress,
      writerUsername: token.writerUsername,
      timestamp: new Date().toISOString(),
      success: false,
      error: error.message,
    };
  }
}

/**
 * Process a batch of claims
 */
async function processBatch(batch, wallet, currentResults) {
  const batchResults = [];

  for (const token of batch) {
    try {
      const result = await claimRewards(token, wallet);
      batchResults.push(result);

      // Save results after each claim to prevent data loss
      const updatedResults = [...currentResults, ...batchResults];
      fs.writeFileSync(OUTPUT_FILE, JSON.stringify(updatedResults, null, 2));
    } catch (error) {
      console.error(
        `❌ Unhandled error claiming rewards for ${token.ticker || "Unknown"}:`,
        error
      );
      batchResults.push({
        tokenAddress: token.tokenAddress,
        tokenTicker: token.ticker,
        tokenName: token.tokenName,
        writerFid: token.writerFid,
        writerAddress: token.writerAddress,
        writerUsername: token.writerUsername,
        timestamp: new Date().toISOString(),
        success: false,
        error: "Unhandled error",
      });
    }

    // Add a small delay between transactions
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  return batchResults;
}

// ============= Main Function =============

async function main() {
  console.log("🚀 Starting Clanker Rewards Claiming Process");
  console.log(`Network: ${USE_MAINNET ? "Base Mainnet" : "Base Sepolia"}`);
  console.log(`Clanker Rewards Contract: ${CLANKER_REWARDS_ADDRESS}`);
  console.log(`Batch Size: ${CLAIM_BATCH_SIZE}`);

  try {
    // Read token deployments
    console.log(`\n📂 Reading token deployments from ${INPUT_FILE}...`);
    const deployments = readTokenDeployments();
    console.log(`✅ Loaded ${deployments.length} token deployments`);

    // Filter deployments with token addresses
    const validDeployments = deployments.filter((d) => d.tokenAddress);
    console.log(
      `✅ Found ${validDeployments.length} deployments with token addresses`
    );

    // Check if we have any existing results
    let existingResults = [];
    if (fs.existsSync(OUTPUT_FILE)) {
      try {
        const data = fs.readFileSync(OUTPUT_FILE, "utf8");
        existingResults = JSON.parse(data);
        console.log(
          `✅ Loaded ${existingResults.length} existing claim results`
        );

        // Filter out tokens that have already been claimed
        const claimedTokenAddresses = new Set(
          existingResults.filter((r) => r.success).map((r) => r.tokenAddress)
        );

        const tokensToProcess = validDeployments.filter(
          (d) => !claimedTokenAddresses.has(d.tokenAddress)
        );

        console.log(
          `✅ ${claimedTokenAddresses.size} tokens already processed`
        );
        console.log(`✅ ${tokensToProcess.length} tokens remaining to process`);

        // Update validDeployments to only include tokens that haven't been processed
        if (tokensToProcess.length < validDeployments.length) {
          validDeployments.splice(
            0,
            validDeployments.length,
            ...tokensToProcess
          );
        }
      } catch (error) {
        console.error(
          `❌ Error loading existing results, starting fresh:`,
          error
        );
      }
    }

    // Set up wallet
    console.log("\n🔐 Setting up wallet...");
    const wallet = setupWallet();
    console.log(`✅ Wallet configured for address: ${wallet.account.address}`);

    // Split tokens into batches
    const batches = chunkArray(validDeployments, CLAIM_BATCH_SIZE);
    console.log(
      `✅ Split ${validDeployments.length} tokens into ${batches.length} batches`
    );

    // Process each batch
    const allResults = [...existingResults];
    for (let i = 0; i < batches.length; i++) {
      console.log(`\n⏱️ Processing batch ${i + 1} of ${batches.length}...`);
      const batch = batches[i];

      // Skip empty batches
      if (batch.length === 0) {
        console.log(`⏭️ Skipping empty batch`);
        continue;
      }

      const batchResults = await processBatch(batch, wallet, allResults);
      allResults.push(...batchResults);

      // Add a delay between batches
      if (i < batches.length - 1) {
        console.log(`⏱️ Waiting before processing next batch...`);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }

    // Save final results
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(allResults, null, 2));

    // Print summary
    const successCount = allResults.filter((r) => r.success).length;
    console.log(`\n✨ Claiming process complete!`);
    console.log(
      `✅ Successfully claimed rewards for ${successCount} out of ${allResults.length} tokens`
    );
    console.log(`💾 Results saved to ${OUTPUT_FILE}`);

    // Calculate total WETH claimed
    const totalWeth = allResults
      .filter((r) => r.success && r.wethAmount)
      .reduce((sum, r) => sum + BigInt(r.wethAmount), BigInt(0));

    console.log(`💰 Total WETH claimed: ${totalWeth.toString()}`);
  } catch (error) {
    console.error("❌ Error in main process:", error);
  }
}

// Execute the script
main().catch(console.error);
