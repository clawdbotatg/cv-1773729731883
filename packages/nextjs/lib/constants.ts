export const CLAWD_TOKEN = "0x9f86dB9fc6f7c9408e8Fda3Ff8ce4e78ac7a6b07";
export const DEAD_ADDRESS = "0x000000000000000000000000000000000000dEaD";
export const CLIENT_WALLET = "0xC99F74bC7c065d8c51BD724Da898d44F775a8a19"; // creator/client — receives 20%
export const BASE_CHAIN_ID = 8453;
export const PRICE_PER_QUERY_USD = 1;
export const BURN_SPLIT = 0.8; // 80% burned
export const CREATOR_SPLIT = 0.2; // 20% to creator
export const SLIPPAGE_TOLERANCE = 0.05; // 5%
export const CACHE_TTL_SECONDS = 900; // 15 minutes
export const MAX_DATA_POINTS = 10000;

// Alchemy RPC — loaded from env, fallback to public
export const ALCHEMY_BASE_RPC = process.env.ALCHEMY_BASE_RPC || "https://mainnet.base.org";

// Allowed queryable fields for AI prompt injection prevention
export const ALLOWED_FIELDS = [
  "from", "to", "value", "blockNum", "hash", "asset",
  "category", "rawContract", "metadata",
] as const;

// Out-of-scope topics
export const OUT_OF_SCOPE_KEYWORDS = [
  "liquidity", "LP", "pool", "swap", "DEX", "uniswap", "aerodrome",
  "price", "market cap", "trading volume",
];
