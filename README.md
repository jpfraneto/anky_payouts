# Anky Payouts

Scripts for analyzing Anky/Clanker token deployments, fetching writer wallet addresses, claiming rewards, and distributing rewards.

## Setup

Install dependencies:

```sh
pnpm install
```

Copy `.env.example` to `.env` and fill in the required values:

```sh
cp .env.example .env
```

Required environment variables:

- `PRIVATE_KEY`: wallet private key used by the claim and distribution scripts
- `NETWORK_ID`: use `base-mainnet` for Base mainnet, otherwise scripts default to Base Sepolia
- `NEYNAR_API_KEY`: Neynar API key for Farcaster data
- `DEGEN_CHAIN_RPC_URL`: Degen Chain RPC URL used by `index.js`

## Scripts

```sh
node index.js
node fetch-writer-addresses.js
node claim_clanker_rewards.js
node distribute_clanker_rewards.js
```
