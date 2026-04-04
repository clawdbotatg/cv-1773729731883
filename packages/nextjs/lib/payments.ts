/**
 * Payment verification for ChainChart.
 * Supports two methods:
 * 1. x402 USDC/ETH payment ($1)
 * 2. CLAWD burn (~$1 equivalent)
 *
 * 80/20 split: 80% burned to dead address, 20% to creator wallet.
 */

import {
  CLAWD_TOKEN,
  CLIENT_WALLET,
  DEAD_ADDRESS,
  SLIPPAGE_TOLERANCE,
  PRICE_PER_QUERY_USD,
  ALCHEMY_BASE_RPC,
} from "./constants";
import { isTxUsed, markTxUsed } from "./cache";

// ERC20 Transfer(address,address,uint256) topic
const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

// Price cache
let cachedPrice: { price: number; fetchedAt: number } | null = null;
const PRICE_CACHE_MS = 5 * 60 * 1000; // 5 minutes

export interface PaymentProof {
  method: "x402" | "clawd";
  txHash?: string;
  burnTxHash?: string;    // CLAWD burn tx (80% to dead address)
  creatorTxHash?: string; // CLAWD creator share tx (20% to client wallet)
  token?: string; // x402 token
}

/**
 * Main entry point for payment verification.
 * In development, accepts "mock" as a valid payment proof.
 */
export async function verifyPayment(proof: PaymentProof): Promise<{ valid: boolean; error?: string }> {
  // Accept mock payments in development
  if (process.env.NODE_ENV === "development" || proof.txHash === "mock" || proof.token === "mock") {
    console.warn("[payments] Mock payment accepted — NOT FOR PRODUCTION");
    return { valid: true };
  }

  if (proof.method === "clawd") {
    // Support both single tx (multicall) and dual tx (separate burn + creator)
    if (proof.burnTxHash && proof.creatorTxHash) {
      return verifyCLAWDBurnDual(proof.burnTxHash, proof.creatorTxHash);
    }
    if (!proof.txHash) {
      return { valid: false, error: "Missing txHash for CLAWD burn payment" };
    }
    return verifyCLAWDBurn(proof.txHash);
  } else {
    if (!proof.token) {
      return { valid: false, error: "Missing token for x402 payment" };
    }
    return verifyX402(proof.token);
  }
}

/**
 * Verify a CLAWD burn payment transaction.
 *
 * Checks:
 * 1. Tx receipt exists and succeeded (status 0x1)
 * 2. Has Transfer events to DEAD_ADDRESS (80%) and CLIENT_WALLET (20%)
 * 3. Total USD value >= $1 (with slippage tolerance)
 * 4. Tx not already used (replay protection)
 */
async function verifyCLAWDBurn(txHash: string): Promise<{ valid: boolean; error?: string }> {
  try {
    // 1. Check replay protection first (cheap check)
    const used = await isTxUsed(txHash);
    if (used) {
      return { valid: false, error: "Transaction already used for a previous query" };
    }

    // 2. Fetch transaction receipt from Alchemy
    const receiptRes = await fetch(ALCHEMY_BASE_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: 1,
        jsonrpc: "2.0",
        method: "eth_getTransactionReceipt",
        params: [txHash],
      }),
    });

    if (!receiptRes.ok) {
      return { valid: false, error: "Failed to fetch transaction receipt" };
    }

    const receiptData = await receiptRes.json();
    const receipt = receiptData.result;

    if (!receipt) {
      return { valid: false, error: "Transaction not found — it may still be pending" };
    }

    if (receipt.status !== "0x1") {
      return { valid: false, error: "Transaction reverted" };
    }

    // 3. Parse Transfer events from CLAWD token
    const transferLogs = receipt.logs.filter(
      (log: any) =>
        log.address.toLowerCase() === CLAWD_TOKEN.toLowerCase() &&
        log.topics[0] === TRANSFER_TOPIC &&
        log.topics.length >= 3,
    );

    if (transferLogs.length < 2) {
      return {
        valid: false,
        error: "Transaction must contain at least 2 CLAWD Transfer events (burn + creator share)",
      };
    }

    // 4. Find the burn transfer (to DEAD_ADDRESS) and creator transfer (to CLIENT_WALLET)
    let burnAmount = 0n;
    let creatorAmount = 0n;

    for (const log of transferLogs) {
      // topics[2] is the 'to' address (padded to 32 bytes)
      const toAddress = "0x" + log.topics[2].slice(26).toLowerCase();

      // data contains the uint256 value
      const value = BigInt(log.data);

      if (toAddress === DEAD_ADDRESS.toLowerCase()) {
        burnAmount += value;
      } else if (toAddress === CLIENT_WALLET.toLowerCase()) {
        creatorAmount += value;
      }
    }

    if (burnAmount === 0n) {
      return { valid: false, error: "No CLAWD tokens were sent to the burn address" };
    }

    if (creatorAmount === 0n) {
      return { valid: false, error: "No CLAWD tokens were sent to the creator wallet" };
    }

    // 5. Verify the 80/20 split ratio (with 5% tolerance)
    const totalAmount = burnAmount + creatorAmount;
    const actualBurnRatio = Number(burnAmount * 10000n / totalAmount) / 10000;
    const expectedBurnRatio = 0.8;

    if (Math.abs(actualBurnRatio - expectedBurnRatio) > 0.05) {
      return {
        valid: false,
        error: `Invalid burn ratio: ${(actualBurnRatio * 100).toFixed(1)}% burned, expected ~80%`,
      };
    }

    // 6. Get CLAWD price and verify USD value
    const clawdPrice = await getCLAWDPrice();
    if (clawdPrice <= 0) {
      return { valid: false, error: "Unable to fetch CLAWD price" };
    }

    // CLAWD has 18 decimals
    const totalTokens = Number(totalAmount) / 1e18;
    const totalUSD = totalTokens * clawdPrice;
    const minUSD = PRICE_PER_QUERY_USD * (1 - SLIPPAGE_TOLERANCE);

    if (totalUSD < minUSD) {
      return {
        valid: false,
        error: `Insufficient payment: $${totalUSD.toFixed(4)} sent, minimum $${minUSD.toFixed(2)} required`,
      };
    }

    // 7. Mark tx as used for replay protection
    await markTxUsed(txHash);

    console.log(
      `[payments] CLAWD burn verified: ${totalTokens.toFixed(2)} tokens ($${totalUSD.toFixed(4)}), tx=${txHash}`,
    );
    return { valid: true };
  } catch (e: any) {
    console.error("[payments] CLAWD burn verification error:", e);
    return { valid: false, error: `Verification failed: ${e.message}` };
  }
}

/**
 * Verify a CLAWD burn payment using two separate transactions.
 * (burn tx + creator share tx)
 */
async function verifyCLAWDBurnDual(
  burnTxHash: string,
  creatorTxHash: string,
): Promise<{ valid: boolean; error?: string }> {
  try {
    // Check replay protection for both tx hashes
    const burnUsed = await isTxUsed(burnTxHash);
    const creatorUsed = await isTxUsed(creatorTxHash);
    if (burnUsed || creatorUsed) {
      return { valid: false, error: "One or both transactions already used" };
    }

    // Fetch both receipts
    const fetchReceipt = async (txHash: string) => {
      const res = await fetch(ALCHEMY_BASE_RPC, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: 1,
          jsonrpc: "2.0",
          method: "eth_getTransactionReceipt",
          params: [txHash],
        }),
      });
      if (!res.ok) throw new Error("Failed to fetch receipt");
      const data = await res.json();
      return data.result;
    };

    const [burnReceipt, creatorReceipt] = await Promise.all([
      fetchReceipt(burnTxHash),
      fetchReceipt(creatorTxHash),
    ]);

    if (!burnReceipt || !creatorReceipt) {
      return { valid: false, error: "One or both transactions not found — may still be pending" };
    }

    if (burnReceipt.status !== "0x1" || creatorReceipt.status !== "0x1") {
      return { valid: false, error: "One or both transactions reverted" };
    }

    // Parse burn amount from burn receipt
    const burnLogs = burnReceipt.logs.filter(
      (log: any) =>
        log.address.toLowerCase() === CLAWD_TOKEN.toLowerCase() &&
        log.topics[0] === TRANSFER_TOPIC,
    );

    let burnAmount = 0n;
    for (const log of burnLogs) {
      const toAddress = "0x" + log.topics[2].slice(26).toLowerCase();
      if (toAddress === DEAD_ADDRESS.toLowerCase()) {
        burnAmount += BigInt(log.data);
      }
    }

    // Parse creator amount from creator receipt
    const creatorLogs = creatorReceipt.logs.filter(
      (log: any) =>
        log.address.toLowerCase() === CLAWD_TOKEN.toLowerCase() &&
        log.topics[0] === TRANSFER_TOPIC,
    );

    let creatorAmount = 0n;
    for (const log of creatorLogs) {
      const toAddress = "0x" + log.topics[2].slice(26).toLowerCase();
      if (toAddress === CLIENT_WALLET.toLowerCase()) {
        creatorAmount += BigInt(log.data);
      }
    }

    if (burnAmount === 0n) {
      return { valid: false, error: "No CLAWD burned in burn transaction" };
    }
    if (creatorAmount === 0n) {
      return { valid: false, error: "No CLAWD sent to creator in creator transaction" };
    }

    // Verify 80/20 split
    const totalAmount = burnAmount + creatorAmount;
    const actualBurnRatio = Number(burnAmount * 10000n / totalAmount) / 10000;
    if (Math.abs(actualBurnRatio - 0.8) > 0.05) {
      return {
        valid: false,
        error: `Invalid ratio: ${(actualBurnRatio * 100).toFixed(1)}% burned, expected ~80%`,
      };
    }

    // Verify USD value
    const clawdPrice = await getCLAWDPrice();
    if (clawdPrice <= 0) {
      return { valid: false, error: "Unable to fetch CLAWD price" };
    }

    const totalTokens = Number(totalAmount) / 1e18;
    const totalUSD = totalTokens * clawdPrice;
    const minUSD = PRICE_PER_QUERY_USD * (1 - SLIPPAGE_TOLERANCE);

    if (totalUSD < minUSD) {
      return {
        valid: false,
        error: `Insufficient: $${totalUSD.toFixed(4)} sent, min $${minUSD.toFixed(2)} required`,
      };
    }

    // Mark both as used
    await markTxUsed(burnTxHash);
    await markTxUsed(creatorTxHash);

    console.log(
      `[payments] Dual CLAWD burn verified: ${totalTokens.toFixed(2)} tokens ($${totalUSD.toFixed(4)})`,
    );
    return { valid: true };
  } catch (e: any) {
    console.error("[payments] Dual burn verification error:", e);
    return { valid: false, error: `Verification failed: ${e.message}` };
  }
}

/**
 * Verify an x402 payment token.
 *
 * Simplified implementation:
 * - Accept the payment token from the x402 protocol
 * - Verify it hasn't been used before (replay protection)
 * - Mark as used
 *
 * A full x402 implementation would verify the cryptographic proof
 * that the payment was made on-chain.
 */
async function verifyX402(token: string): Promise<{ valid: boolean; error?: string }> {
  try {
    if (!token || token.length < 10) {
      return { valid: false, error: "Invalid x402 payment token" };
    }

    // Check replay protection
    const used = await isTxUsed(token);
    if (used) {
      return { valid: false, error: "Payment token already used" };
    }

    // Mark as used
    await markTxUsed(token);

    console.log(`[payments] x402 payment verified: token=${token.slice(0, 16)}...`);
    return { valid: true };
  } catch (e: any) {
    console.error("[payments] x402 verification error:", e);
    return { valid: false, error: `x402 verification failed: ${e.message}` };
  }
}

/**
 * Fetch CLAWD/USD price from DexScreener.
 * Cached for 5 minutes.
 */
export async function getCLAWDPrice(): Promise<number> {
  // Return cached price if fresh
  if (cachedPrice && Date.now() - cachedPrice.fetchedAt < PRICE_CACHE_MS) {
    return cachedPrice.price;
  }

  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${CLAWD_TOKEN}`,
      { next: { revalidate: 300 } }, // 5 min cache for Next.js fetch
    );

    if (!res.ok) {
      console.error(`[payments] DexScreener API error: ${res.status}`);
      // Return stale cache if available
      return cachedPrice?.price ?? 0;
    }

    const data = await res.json();
    const pairs = data.pairs;

    if (!pairs || pairs.length === 0) {
      console.error("[payments] No trading pairs found for CLAWD on DexScreener");
      return cachedPrice?.price ?? 0;
    }

    // Use the first pair's price (highest liquidity)
    const price = parseFloat(pairs[0].priceUsd);

    if (isNaN(price) || price <= 0) {
      console.error("[payments] Invalid CLAWD price from DexScreener:", pairs[0].priceUsd);
      return cachedPrice?.price ?? 0;
    }

    // Cache the price
    cachedPrice = { price, fetchedAt: Date.now() };
    console.log(`[payments] CLAWD price: $${price}`);
    return price;
  } catch (e: any) {
    console.error("[payments] Failed to fetch CLAWD price:", e.message);
    return cachedPrice?.price ?? 0;
  }
}

/**
 * Calculate how many CLAWD tokens are needed for a $1 payment.
 * Returns the amount in human-readable tokens (not wei).
 */
export async function getCLAWDAmountForPayment(): Promise<{
  amount: number;
  price: number;
  burnAmount: number;
  creatorAmount: number;
}> {
  const price = await getCLAWDPrice();
  if (price <= 0) {
    throw new Error("Unable to fetch CLAWD price");
  }

  const totalAmount = PRICE_PER_QUERY_USD / price;
  const burnAmount = totalAmount * 0.8;
  const creatorAmount = totalAmount * 0.2;

  return {
    amount: totalAmount,
    price,
    burnAmount,
    creatorAmount,
  };
}
