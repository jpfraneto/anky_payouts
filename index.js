// ✨✨✨ Simplified Anky-Clanker Analyzer ✨✨✨
// This script analyzes @anky's posts on Farcaster that tag @clanker
// and fetches token metadata from the blockchain

import fs from "fs";
import axios from "axios";
import { createPublicClient, http } from "viem";
import { base } from "viem/chains";
import dotenv from "dotenv";

dotenv.config();

// 🔑 Configuration
const ANKY_FID = 18350;
const CLANKER_USERNAME = "clanker";
const CONTRACT_ADDRESS = "0xBc25EA092e9BEd151FD1947eE1Cf957cfdd580ef";
const DEGEN_CHAIN_RPC_URL = process.env.DEGEN_CHAIN_RPC_URL;
const IPFS_GATEWAY = "https://anky.mypinata.cloud/ipfs/";
const OUTPUT_FILE = "anky_clanker_deployments.json";
const ENHANCED_OUTPUT_FILE = "enhanced_anky_clanker_deployments.json";

// Neynar API Key
const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY;

if (!DEGEN_CHAIN_RPC_URL) {
  throw new Error("DEGEN_CHAIN_RPC_URL environment variable is required");
}

if (!NEYNAR_API_KEY) {
  throw new Error("NEYNAR_API_KEY environment variable is required");
}

// 📊 Initialize data structure to store results
const tokenDeployments = [];

// Print a fancy header
console.log(`
🔮✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨🔮
✨                                                  ✨
✨         SIMPLIFIED ANKY-CLANKER ANALYZER         ✨
✨                                                  ✨
🔮✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨✨🔮
`);

// ==================== FARCASTER DATA FETCHING ====================

/**
 * Extract token information from an Anky cast
 * @param {Object} cast - The cast object from Neynar API
 * @returns {Object|null} Extracted token info or null if not a deployment cast
 */
function extractTokenInfoFromCast(cast) {
  // Check if this cast mentions @clanker
  const isClankerMentioned = cast.mentioned_profiles?.some(
    (profile) => profile.username === CLANKER_USERNAME
  );

  if (!isClankerMentioned) {
    return null;
  }

  // Now we need to extract token details from the cast text
  // Format example: "@clanker deploy $TOKEN_NAME: "token description""
  const castText = cast.text;

  try {
    // Extract token ticker (format: $TOKEN_NAME)
    const tickerMatch = castText.match(/\$([A-Z0-9_]+)/);
    const ticker = tickerMatch ? tickerMatch[1] : null;

    // Extract token name/description (format: "token description")
    const nameMatch = castText.match(/[""]([^""]+)[""]/);
    const tokenName = nameMatch ? nameMatch[1] : null;

    return {
      castHash: cast.hash,
      tokenName: tokenName,
      ticker: ticker,
      timestamp: cast.timestamp,
      authorUsername: cast.author.username,
      authorFid: cast.author.fid,
      clankerReplyHash: null, // Will be populated later
      clankerLink: null, // Will be populated later
      tokenAddress: null, // Will be populated later
    };
  } catch (error) {
    console.log(`❌ Error parsing cast ${cast.hash}:`, error);
    return null;
  }
}

/**
 * Extract token contract address from clanker's reply
 * @param {Object} reply - The reply cast object
 * @returns {Object|null} Extracted address info or null if not found
 */
function extractTokenAddressFromReply(reply) {
  if (reply.author.username !== CLANKER_USERNAME) {
    return null;
  }

  const replyText = reply.text;

  // Extract token address (format: 0x...)
  const addressMatch = replyText.match(/0x[a-fA-F0-9]{40}/);
  const tokenAddress = addressMatch ? addressMatch[0] : null;

  // Extract clanker link
  const linkMatches = replyText.match(/(https:\/\/[^\s]+)/g);
  const clankerLink = linkMatches ? linkMatches[0] : null;

  return {
    clankerReplyHash: reply.hash,
    clankerLink: clankerLink,
    tokenAddress: tokenAddress,
  };
}

/**
 * Fetch all casts from a user
 * @param {number} fid - The user's FID
 * @returns {Promise<Array>} Array of cast objects
 */
async function fetchUserCasts(fid) {
  console.log(`🔍 Fetching casts for user FID: ${fid}...`);
  let allCasts = [];
  let cursor = null;
  let hasMore = true;

  while (hasMore) {
    try {
      const url = `https://api.neynar.com/v2/farcaster/feed/user/casts?fid=${fid}&limit=150${
        cursor ? `&cursor=${cursor}` : ""
      }`;
      console.log(`🌐 Making API request to: ${url}`);

      const response = await axios.get(url, {
        headers: {
          accept: "application/json",
          "x-api-key": NEYNAR_API_KEY,
        },
      });

      const { casts, next } = response.data;
      allCasts = [...allCasts, ...casts];

      // Check if there are more casts to fetch
      if (next && next.cursor) {
        cursor = next.cursor;
        console.log(
          `✅ Fetched ${casts.length} casts! 📜 Fetching more with cursor: ${cursor}`
        );
      } else {
        console.log(`🎉 No more casts to fetch!`);
        hasMore = false;
      }
    } catch (error) {
      console.error("❌ Error fetching casts:", error.message);
      if (error.response) {
        console.error("🔴 API response:", error.response.data);
      }
      hasMore = false;
    }
  }

  console.log(`📊 Total casts fetched: ${allCasts.length}`);
  return allCasts;
}

/**
 * Fetch conversation for a specific cast to get replies
 * @param {string} castHash - The hash of the cast
 * @returns {Promise<Array>} Array of reply objects
 */
async function fetchCastConversation(castHash) {
  try {
    const url = `https://api.neynar.com/v2/farcaster/cast/conversation?identifier=${castHash}&type=hash&reply_depth=1`;
    console.log(
      `💬 Fetching conversation for cast: ${castHash.substring(0, 10)}...`
    );

    const response = await axios.get(url, {
      headers: {
        accept: "application/json",
        "x-api-key": NEYNAR_API_KEY,
      },
    });

    // The API returns the conversation which includes the direct replies
    if (response.data.conversation && response.data.conversation.cast) {
      const replies = response.data.conversation.cast.direct_replies || [];
      console.log(`📩 Found ${replies.length} replies for this cast`);
      return replies;
    }

    console.log(
      `⚠️ No conversation data found for cast ${castHash.substring(0, 10)}...`
    );
    return [];
  } catch (error) {
    console.error(
      `❌ Error fetching conversation for cast ${castHash.substring(
        0,
        10
      )}...:`,
      error.message
    );
    return [];
  }
}

// ==================== DEGEN CHAIN INTERACTION ====================

// 📜 Configure Degen Chain
const degenChain = {
  ...base,
  id: 666666666, // Degen Chain ID from the screenshot
  name: "Degen Chain",
  rpcUrls: {
    default: {
      http: [DEGEN_CHAIN_RPC_URL],
    },
    public: {
      http: [DEGEN_CHAIN_RPC_URL],
    },
  },
};

// Create public client for Degen Chain
const client = createPublicClient({
  chain: degenChain,
  transport: http(),
});

// Simplified ABI with just the tokenURI function
const CONTRACT_ABI = [
  {
    inputs: [{ internalType: "uint256", name: "tokenId", type: "uint256" }],
    name: "tokenURI",
    outputs: [{ internalType: "string", name: "", type: "string" }],
    stateMutability: "view",
    type: "function",
  },
];

/**
 * Fetch token URI from the contract
 * @param {number} tokenId - The token ID
 * @returns {Promise<string|null>} The token URI or null on error
 */
async function fetchTokenURI(tokenId) {
  try {
    console.log(`🔍 Fetching tokenURI for token ID ${tokenId}...`);
    const tokenURI = await client.readContract({
      address: CONTRACT_ADDRESS,
      abi: CONTRACT_ABI,
      functionName: "tokenURI",
      args: [BigInt(tokenId)],
    });

    console.log(`✅ Got tokenURI: ${tokenURI}`);
    return tokenURI;
  } catch (error) {
    // Don't log errors for non-existent tokens
    if (!error.message.includes("Token does not exist")) {
      console.error(
        `❌ Error fetching tokenURI for token ID ${tokenId}:`,
        error.message
      );
    }
    return null;
  }
}

/**
 * Fetch metadata from IPFS
 * @param {string} ipfsHash - The IPFS hash
 * @returns {Promise<Object|null>} The metadata or null on error
 */
async function fetchMetadataFromIPFS(ipfsHash) {
  try {
    // Clean up the hash if it has ipfs:// prefix
    const cleanHash = ipfsHash.replace("ipfs://", "");
    const url = `${IPFS_GATEWAY}${cleanHash}`;

    console.log(`🌐 Fetching metadata from ${url}`);
    const response = await axios.get(url);
    return response.data;
  } catch (error) {
    console.error(
      `❌ Error fetching metadata from IPFS for ${ipfsHash}:`,
      error.message
    );
    return null;
  }
}

/**
 * Extract writer FID from token metadata
 * @param {Object} metadata - The token metadata
 * @returns {number|null} The writer FID or null if not found
 */
function extractWriterFid(metadata) {
  if (metadata && metadata.attributes) {
    const writerFidAttr = metadata.attributes.find(
      (attr) =>
        attr.trait_type === "writer fid" || attr.trait_type === "writer_fid"
    );

    if (writerFidAttr) {
      return Number(writerFidAttr.value);
    }
  }

  return null;
}

// ==================== MAIN SCRIPT ====================

async function analyzeAnkyClankerData() {
  try {
    console.log(`\n🚀 PHASE 1: Farcaster Data Collection 🚀`);
    console.log(`==========================================`);

    // Step 1: Fetch all of Anky's casts
    console.log(`\n📡 STEP 1: Fetching all of @anky's casts...`);
    const ankyCasts = await fetchUserCasts(ANKY_FID);

    // Step 2: Filter for casts that mention @clanker and extract initial info
    console.log(`\n🧮 STEP 2: Analyzing casts for @clanker mentions...`);
    let clankerMentionCount = 0;

    for (const cast of ankyCasts) {
      const tokenInfo = extractTokenInfoFromCast(cast);

      if (tokenInfo) {
        clankerMentionCount++;
        console.log(
          `✨ Found clanker deployment: $${
            tokenInfo.ticker || "Unknown token"
          } - "${tokenInfo.tokenName || "Unnamed"}" 🎮`
        );
        tokenDeployments.push(tokenInfo);
      } else {
        // Concise log for non-relevant casts
        process.stdout.write(".");
        if (clankerMentionCount % 50 === 0) process.stdout.write("\n");
      }
    }

    console.log(
      `\n\n🎯 Found ${tokenDeployments.length} potential token deployments out of ${ankyCasts.length} total casts`
    );

    // Step 3: For each deployment, fetch the conversation to find clanker's reply
    console.log(`\n💬 STEP 3: Fetching replies for each deployment...`);
    let successfulMatches = 0;

    for (let i = 0; i < tokenDeployments.length; i++) {
      const deployment = tokenDeployments[i];
      console.log(
        `\n🔍 [${i + 1}/${
          tokenDeployments.length
        }] Looking for @clanker's reply to cast about $${
          deployment.ticker || "Unknown"
        }...`
      );

      const replies = await fetchCastConversation(deployment.castHash);
      let foundClankerReply = false;

      // Find clanker's reply
      for (const reply of replies) {
        const replyInfo = extractTokenAddressFromReply(reply);

        if (replyInfo) {
          // Update the deployment info with clanker's reply data
          tokenDeployments[i] = {
            ...deployment,
            ...replyInfo,
          };
          console.log(
            `💎 Found clanker's reply with token address: ${
              replyInfo.tokenAddress || "Not found"
            }`
          );
          foundClankerReply = true;
          successfulMatches++;
          break;
        }
      }

      if (!foundClankerReply) {
        console.log(`⚠️ No clanker reply found for this deployment`);
      }
    }

    // Step 4: Save the initial results
    console.log(`\n💾 STEP 4: Saving initial results to ${OUTPUT_FILE}...`);
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(tokenDeployments, null, 2));

    console.log(
      `\n🎉 Farcaster analysis complete! Found ${successfulMatches} confirmed clanker deployments.`
    );

    // Step 5: Fetch token metadata from the contract
    console.log(`\n\n🚀 PHASE 2: Token Metadata Collection 🚀`);
    console.log(`=========================================`);

    console.log(`\n🔍 STEP 5: Scanning token IDs to fetch metadata...`);

    // Create a map to store token metadata by ticker
    const tokenMetadataMap = new Map();
    // Maximum token ID to scan (adjust as needed)
    const MAX_TOKEN_ID = 100;

    // Scan all possible token IDs to find token URIs
    for (let tokenId = 0; tokenId < MAX_TOKEN_ID; tokenId++) {
      const tokenURI = await fetchTokenURI(tokenId);

      if (tokenURI) {
        // Extract IPFS hash from URI (format: ipfs://HASH)
        const ipfsHash = tokenURI.replace("ipfs://", "");

        // Fetch metadata from IPFS
        const metadata = await fetchMetadataFromIPFS(ipfsHash);

        if (metadata) {
          // Find the ticker in the metadata attributes
          const tickerAttr = metadata.attributes?.find(
            (attr) => attr.trait_type === "ticker"
          );

          const writerFid = extractWriterFid(metadata);

          if (tickerAttr && tickerAttr.value) {
            // Clean up ticker (remove $ if present)
            const ticker = tickerAttr.value.replace("$", "");

            console.log(
              `✅ Found token #${tokenId}: $${ticker}, Writer FID: ${
                writerFid || "Unknown"
              }`
            );

            // Store in our map
            tokenMetadataMap.set(ticker, {
              tokenId,
              metadata,
              writerFid,
              ipfsHash,
            });
          }
        }
      }
    }

    console.log(
      `\n📊 Found metadata for ${tokenMetadataMap.size} tokens on the contract`
    );

    // Step 6: Enhance our deployment data with metadata
    console.log(`\n🔄 STEP 6: Matching Farcaster data with token metadata...`);

    let enhancedCount = 0;

    for (let i = 0; i < tokenDeployments.length; i++) {
      const deployment = tokenDeployments[i];

      if (deployment.ticker && tokenMetadataMap.has(deployment.ticker)) {
        const tokenData = tokenMetadataMap.get(deployment.ticker);

        // Enhance the deployment with metadata
        tokenDeployments[i].tokenId = tokenData.tokenId;
        tokenDeployments[i].writerFid = tokenData.writerFid;
        tokenDeployments[i].ipfsHash = tokenData.ipfsHash;
        tokenDeployments[i].metadataName = tokenData.metadata.name;

        console.log(
          `✅ Matched $${deployment.ticker} with Writer FID: ${
            tokenData.writerFid || "Unknown"
          }`
        );
        enhancedCount++;
      } else {
        console.log(
          `⚠️ No metadata found for token $${deployment.ticker || "Unknown"}`
        );
      }
    }

    console.log(
      `\n✨ Enhanced ${enhancedCount} deployments with token metadata`
    );

    // Step 7: Save the enhanced results
    console.log(
      `\n💾 STEP 7: Saving enhanced results to ${ENHANCED_OUTPUT_FILE}...`
    );
    fs.writeFileSync(
      ENHANCED_OUTPUT_FILE,
      JSON.stringify(tokenDeployments, null, 2)
    );

    // Step 8: Print summary
    console.log(`\n📊 Summary of Findings 📊`);
    console.log(`=========================`);

    // Group by writer FID
    const deploymentsByWriterFid = {};
    tokenDeployments.forEach((d) => {
      if (d.writerFid) {
        const fid = d.writerFid;
        deploymentsByWriterFid[fid] = deploymentsByWriterFid[fid] || [];
        deploymentsByWriterFid[fid].push(d);
      }
    });

    console.log(`\n👥 Tokens by Writer FID:`);
    Object.entries(deploymentsByWriterFid)
      .sort((a, b) => b[1].length - a[1].length)
      .forEach(([fid, deployments]) => {
        console.log(`   FID ${fid}: ${deployments.length} tokens`);
      });

    // Print most recent deployments
    const validDeployments = tokenDeployments.filter(
      (d) => d.tokenAddress && d.writerFid
    );

    console.log(`\n🏆 Most recent token deployments with writer info:`);
    validDeployments
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
      .slice(0, 10)
      .forEach((d, index) => {
        console.log(
          `   ${index + 1}. $${d.ticker || "Unknown"} - "${
            d.tokenName || "Unnamed"
          }" by Writer FID ${d.writerFid || "Unknown"} (${new Date(
            d.timestamp
          ).toLocaleDateString()})`
        );
      });

    console.log(
      `\n✨ Analysis complete! ${enhancedCount} tokens enriched with writer information. ✨`
    );
  } catch (error) {
    console.error("❌ Unhandled error:", error);
  }
}

// Run the script
analyzeAnkyClankerData().catch(console.error);
