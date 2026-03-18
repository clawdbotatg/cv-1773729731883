/**
 * Caching layer for ChainChart.
 * 
 * TODO: Replace with Vercel KV when available.
 * Currently uses in-memory Map for development.
 * 
 * Features:
 * - 15-min TTL keyed by query hash
 * - isTxUsed replay protection
 */

import { createHash } from "crypto";
import { CACHE_TTL_SECONDS } from "./constants";

interface CacheEntry {
  data: string;
  expiresAt: number;
}

// In-memory cache (replaced by Vercel KV in production)
// TODO: Replace with @vercel/kv when credentials available
const cache = new Map<string, CacheEntry>();
const usedTxHashes = new Set<string>();

export function hashQuery(query: string): string {
  return createHash("sha256").update(query.toLowerCase().trim()).digest("hex").slice(0, 16);
}

export async function getCached(query: string): Promise<string | null> {
  const key = `chart:${hashQuery(query)}`;
  
  // TODO: Use Vercel KV
  // const cached = await kv.get(key);
  const entry = cache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.data;
  }
  cache.delete(key);
  return null;
}

export async function setCache(query: string, chartData: string): Promise<void> {
  const key = `chart:${hashQuery(query)}`;
  
  // TODO: Use Vercel KV
  // await kv.set(key, chartData, { ex: CACHE_TTL_SECONDS });
  cache.set(key, {
    data: chartData,
    expiresAt: Date.now() + CACHE_TTL_SECONDS * 1000,
  });
}

export async function isTxUsed(txHash: string): Promise<boolean> {
  // TODO: Use Vercel KV
  // return !!(await kv.get(`tx:${txHash}`));
  return usedTxHashes.has(txHash);
}

export async function markTxUsed(txHash: string): Promise<void> {
  // TODO: Use Vercel KV
  // await kv.set(`tx:${txHash}`, "1", { ex: 86400 }); // 24h expiry
  usedTxHashes.add(txHash);
}
