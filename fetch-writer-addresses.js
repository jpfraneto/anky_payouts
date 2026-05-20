// ✨ Writer Address Fetcher for Anky-Clanker Tokens ✨
// This script enhances token data with writer Ethereum addresses from Neynar API

import fs from "fs";
import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

// Configuration
const NEYNAR_API_KEY = process.env.NEYNAR_API_KEY;
const INPUT_FILE = "enhanced_anky_clanker_deployments.json";
const OUTPUT_FILE = "writer_enhanced_deployments.json";

if (!NEYNAR_API_KEY) {
  throw new Error("NEYNAR_API_KEY environment variable is required");
}

/**
 * Read token deployments from file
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
 * Extract unique writer FIDs from deployments
 */
function extractUniqueFids(deployments) {
  // Get all writerFids
  const fids = deployments
    .filter((d) => d.writerFid) // Filter out undefined writerFids
    .map((d) => d.writerFid); // Extract writerFid values

  // Remove duplicates using a Set
  return [...new Set(fids)];
}

/**
 * Chunk an array into smaller arrays of specified size
 */
function chunkArray(array, chunkSize) {
  const chunks = [];
  for (let i = 0; i < array.length; i += chunkSize) {
    chunks.push(array.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Fetch user data for a batch of FIDs from Neynar API
 */
async function fetchUserData(fids) {
  if (fids.length === 0) return [];

  try {
    const fidsString = fids.join(",");
    const url = `https://api.neynar.com/v2/farcaster/user/bulk?fids=${fidsString}`;

    console.log(`🌐 Fetching data for ${fids.length} FIDs: ${fids.join(", ")}`);

    const response = await axios.get(url, {
      headers: {
        accept: "application/json",
        "x-api-key": NEYNAR_API_KEY,
      },
    });

    if (response.data && response.data.users) {
      return response.data.users;
    }

    return [];
  } catch (error) {
    console.error("❌ Error fetching user data from Neynar:", error.message);
    if (error.response) {
      console.error("API response:", error.response.data);
    }
    return [];
  }
}

/**
 * Extract Ethereum addresses from user data
 */
function extractAddressesFromUserData(users) {
  const fidToAddressMap = {};

  users.forEach((user) => {
    const fid = user.fid;
    const ethAddresses = user.verified_addresses?.eth_addresses || [];

    // Use custody address if no verified addresses are found
    const address =
      ethAddresses.length > 0 ? ethAddresses[0] : user.custody_address;

    if (address) {
      fidToAddressMap[fid] = {
        address,
        username: user.username,
        displayName: user.display_name,
        isVerified: ethAddresses.length > 0,
      };
    }
  });

  return fidToAddressMap;
}

/**
 * Enhance deployments with writer address information
 */
function enhanceDeploymentsWithAddresses(deployments, fidToAddressMap) {
  return deployments.map((deployment) => {
    if (deployment.writerFid && fidToAddressMap[deployment.writerFid]) {
      const writerInfo = fidToAddressMap[deployment.writerFid];
      return {
        ...deployment,
        writerAddress: writerInfo.address,
        writerUsername: writerInfo.username,
        writerDisplayName: writerInfo.displayName,
        writerAddressVerified: writerInfo.isVerified,
      };
    }
    return deployment;
  });
}

/**
 * Main function to fetch writer addresses and enhance token data
 */
async function fetchWriterAddresses() {
  console.log("🚀 Starting Writer Address Fetcher");

  // Step 1: Read token deployments
  console.log(`\n📂 Reading token deployments from ${INPUT_FILE}...`);
  const deployments = readTokenDeployments();
  console.log(`✅ Loaded ${deployments.length} token deployments`);

  // Step 2: Extract unique writer FIDs
  console.log("\n🔍 Extracting unique writer FIDs...");
  const uniqueFids = extractUniqueFids(deployments);
  console.log(`✅ Found ${uniqueFids.length} unique writer FIDs`);

  // Step 3: Chunk FIDs into batches of 100 (Neynar API limit)
  const fidChunks = chunkArray(uniqueFids, 100);
  console.log(`✅ Split into ${fidChunks.length} batch(es) for API calls`);

  // Step 4: Fetch user data for each batch
  console.log("\n🌐 Fetching user data from Neynar API...");
  let allUsers = [];

  for (let i = 0; i < fidChunks.length; i++) {
    const chunk = fidChunks[i];
    console.log(`\n🔄 Processing batch ${i + 1} of ${fidChunks.length}...`);

    const users = await fetchUserData(chunk);
    allUsers = [...allUsers, ...users];

    // Add a small delay between API calls
    if (i < fidChunks.length - 1) {
      console.log("⏳ Waiting before next API call...");
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }

  console.log(`✅ Fetched data for ${allUsers.length} users`);

  // Step 5: Extract Ethereum addresses
  console.log("\n🔑 Extracting Ethereum addresses...");
  const fidToAddressMap = extractAddressesFromUserData(allUsers);

  const fidsWithAddresses = Object.keys(fidToAddressMap).length;
  console.log(
    `✅ Found addresses for ${fidsWithAddresses} out of ${uniqueFids.length} FIDs`
  );

  // Step 6: Enhance deployments with addresses
  console.log("\n🔄 Enhancing token deployments with writer addresses...");
  const enhancedDeployments = enhanceDeploymentsWithAddresses(
    deployments,
    fidToAddressMap
  );

  const deploymentsWithAddresses = enhancedDeployments.filter(
    (d) => d.writerAddress
  ).length;
  console.log(
    `✅ Enhanced ${deploymentsWithAddresses} deployments with writer addresses`
  );

  // Step 7: Save enhanced data
  console.log(`\n💾 Saving enhanced data to ${OUTPUT_FILE}...`);
  fs.writeFileSync(OUTPUT_FILE, JSON.stringify(enhancedDeployments, null, 2));

  console.log(
    `\n✨ Process complete! Enhanced data saved to ${OUTPUT_FILE} ✨`
  );

  // Step 8: Generate FID to address mapping for the rewards claimer script
  console.log("\n📝 FID to Address mapping for the rewards claimer script:");
  console.log("\nconst FID_TO_ADDRESS = {");

  Object.entries(fidToAddressMap).forEach(([fid, info]) => {
    console.log(`  ${fid}: '${info.address}', // ${info.username}`);
  });

  console.log("};");

  return {
    enhancedDeployments,
    fidToAddressMap,
  };
}

// Run the script
fetchWriterAddresses().catch(console.error);
