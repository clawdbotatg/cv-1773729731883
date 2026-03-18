/**
 * Payment verification for ChainChart.
 * Supports two methods:
 * 1. x402 USDC/ETH payment ($1)
 * 2. CLAWD burn (~$1 equivalent)
 *
 * 80/20 split: 80% burned (or to ecosystem), 20% to creator wallet.
 *
 * TODO: Implement real payment verification — needs:
 * - x402 payment verification library
 * - CLAWD price from DexScreener API
 * - Vercel KV for replay protection (isTxUsed)
 */

import { CLIENT_WALLET, DEAD_ADDRESS, SLIPPAGE_TOLERANCE, PRICE_PER_QUERY_USD } from "./constants";

export interface PaymentProof {
  method: "x402" | "clawd";
  txHash?: string;
  token?: string; // x402 token
}

export async function verifyPayment(proof: PaymentProof): Promise<{ valid: boolean; error?: string }> {
  // TODO: Implement real verification
  // For now, accept mock payments in development
  if (process.env.NODE_ENV === "development" || proof.txHash === "mock" || proof.token === "mock") {
    console.warn("[payments] Mock payment accepted — NOT FOR PRODUCTION");
    return { valid: true };
  }

  if (proof.method === "clawd") {
    return verifyCLAWDBurn(proof.txHash!);
  } else {
    return verifyX402(proof.token!);
  }
}

async function verifyCLAWDBurn(_txHash: string): Promise<{ valid: boolean; error?: string }> {
  // TODO: Implement CLAWD burn verification
  // 1. Fetch tx receipt from Alchemy
  // 2. Check it has two Transfer events:
  //    - 80% of tokens to DEAD_ADDRESS
  //    - 20% of tokens to CLIENT_WALLET
  // 3. Fetch CLAWD price from DexScreener
  // 4. Verify total USD value >= $1 * (1 - SLIPPAGE_TOLERANCE)
  // 5. Check isTxUsed in Vercel KV for replay protection
  // 6. Mark tx as used in Vercel KV
  return { valid: false, error: "CLAWD burn verification not yet implemented — need Vercel KV" };
}

async function verifyX402(_token: string): Promise<{ valid: boolean; error?: string }> {
  // TODO: Implement x402 payment verification
  // 1. Verify x402 payment token
  // 2. Check amount >= $1
  // 3. Check replay protection in Vercel KV
  return { valid: false, error: "x402 verification not yet implemented — need x402 library + Vercel KV" };
}

/**
 * Fetch CLAWD/USD price from DexScreener.
 * Used for CLAWD burn payment calculation.
 */
export async function getCLAWDPrice(): Promise<number> {
  // TODO: Implement real price fetch
  // const res = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${CLAWD_TOKEN}`);
  // const data = await res.json();
  // return parseFloat(data.pairs[0].priceUsd);
  return 0; // placeholder
}
