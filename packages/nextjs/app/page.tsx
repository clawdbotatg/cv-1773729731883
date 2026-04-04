"use client";

import { useState, useEffect, useCallback } from "react";
import { useAccount, useSwitchChain, useWalletClient, usePublicClient } from "wagmi";
import { parseUnits, encodeFunctionData, type Hex } from "viem";
import type { NextPage } from "next";
import { RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";

const EXAMPLE_PROMPTS = [
  "Show daily CLAWD burn volume over the last 30 days",
  "Top 10 CLAWD holders by transfer volume this week",
  "CLAWD transfers per hour for the last 24 hours",
  "Largest single CLAWD transfers in the last 7 days",
  "Number of unique CLAWD senders vs receivers per day",
];

const CLAWD_TOKEN = "0x9f86dB9fc6f7c9408e8Fda3Ff8ce4e78ac7a6b07" as const;
const DEAD_ADDRESS = "0x000000000000000000000000000000000000dEaD" as const;
const CLIENT_WALLET = "0xC99F74bC7c065d8c51BD724Da898d44F775a8a19" as const;
const BASE_CHAIN_ID = 8453;

// ERC20 transfer(address,uint256) function selector
const ERC20_TRANSFER_ABI = [
  {
    name: "transfer",
    type: "function",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
    stateMutability: "nonpayable",
  },
] as const;

type Step = "idle" | "fetching-price" | "awaiting-burn" | "burning" | "verifying" | "generating" | "success" | "error";

interface PriceData {
  amount: number;
  price: number;
  burnAmount: number;
  creatorAmount: number;
}

const STEP_LABELS: Record<Step, string> = {
  idle: "",
  "fetching-price": "Fetching CLAWD price...",
  "awaiting-burn": "Ready to burn — confirm the transactions",
  burning: "Sending burn transaction...",
  verifying: "Verifying payment...",
  generating: "Fetching on-chain data & rendering chart...",
  success: "Chart ready!",
  error: "Something went wrong",
};

const Home: NextPage = () => {
  const { address: connectedAddress, chain } = useAccount();
  const { switchChain } = useSwitchChain();
  const { data: walletClient } = useWalletClient();
  const publicClient = usePublicClient();

  const [query, setQuery] = useState("");
  const [step, setStep] = useState<Step>("idle");
  const [chartImage, setChartImage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"x402" | "clawd">("clawd");
  const [priceData, setPriceData] = useState<PriceData | null>(null);

  const notConnected = !connectedAddress;
  const wrongNetwork = chain?.id !== BASE_CHAIN_ID;
  const isProcessing = !["idle", "success", "error"].includes(step);

  // Fetch CLAWD price on mount and when payment method changes
  useEffect(() => {
    if (paymentMethod === "clawd") {
      fetch("/api/price")
        .then(r => r.json())
        .then(data => {
          if (data.amount) setPriceData(data);
        })
        .catch(() => {});
    }
  }, [paymentMethod]);

  const resetState = useCallback(() => {
    setStep("idle");
    setChartImage(null);
    setErrorMessage(null);
  }, []);

  /**
   * Handle chart generation with CLAWD burn payment.
   * Flow: fetch price → send 2 transfers (burn + creator) → verify → generate
   */
  const handleCLAWDBurn = async () => {
    if (!walletClient || !connectedAddress) return;

    try {
      // Step 1: Fetch fresh price
      setStep("fetching-price");
      const priceRes = await fetch("/api/price");
      const price: PriceData = await priceRes.json();
      if (!price.amount) throw new Error("Unable to fetch CLAWD price");
      setPriceData(price);

      // Step 2: Send burn transaction (80% to dead address)
      setStep("burning");
      const burnWei = parseUnits(price.burnAmount.toFixed(18), 18);
      const creatorWei = parseUnits(price.creatorAmount.toFixed(18), 18);

      // Encode both transfers as separate transactions
      // First: 80% burn to dead address
      const burnTxHash = await walletClient.sendTransaction({
        to: CLAWD_TOKEN,
        data: encodeFunctionData({
          abi: ERC20_TRANSFER_ABI,
          functionName: "transfer",
          args: [DEAD_ADDRESS, burnWei],
        }),
        chain: { id: BASE_CHAIN_ID } as any,
        account: connectedAddress,
      });

      // Second: 20% to creator wallet
      const creatorTxHash = await walletClient.sendTransaction({
        to: CLAWD_TOKEN,
        data: encodeFunctionData({
          abi: ERC20_TRANSFER_ABI,
          functionName: "transfer",
          args: [CLIENT_WALLET, creatorWei],
        }),
        chain: { id: BASE_CHAIN_ID } as any,
        account: connectedAddress,
      });

      // Wait for both transactions to be mined
      setStep("verifying");
      if (publicClient) {
        await Promise.all([
          publicClient.waitForTransactionReceipt({ hash: burnTxHash }),
          publicClient.waitForTransactionReceipt({ hash: creatorTxHash }),
        ]);
      }

      // Step 3: Generate chart with both payment tx hashes
      setStep("generating");
      const res = await fetch("/api/chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          paymentMethod: "clawd",
          burnTxHash,
          creatorTxHash,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      setChartImage(data.chart);
      setStep("success");
    } catch (e: any) {
      console.error("[page] CLAWD burn error:", e);
      if (e.message?.includes("User rejected") || e.message?.includes("denied")) {
        setErrorMessage("Transaction cancelled by user");
      } else {
        setErrorMessage(e.message || "Failed to process CLAWD burn payment");
      }
      setStep("error");
    }
  };

  /**
   * Handle chart generation with x402 payment.
   * Flow: call API → if 402 → handle payment → retry
   */
  const handleX402 = async () => {
    try {
      setStep("generating");
      const res = await fetch("/api/chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          paymentMethod: "x402",
          paymentProof: "mock", // x402 integration TODO for production
        }),
      });

      if (res.status === 402) {
        // x402 payment required — for prototype, show helpful message
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Payment required. x402 integration coming soon — try CLAWD burn instead.");
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      setChartImage(data.chart);
      setStep("success");
    } catch (e: any) {
      setErrorMessage(e.message || "Failed to generate chart");
      setStep("error");
    }
  };

  const handleSubmit = async () => {
    if (!query.trim()) return;
    setErrorMessage(null);
    setChartImage(null);

    if (paymentMethod === "clawd") {
      await handleCLAWDBurn();
    } else {
      await handleX402();
    }
  };

  const handleDownload = () => {
    if (!chartImage) return;
    const link = document.createElement("a");
    link.href = chartImage;
    link.download = `chainchart-${Date.now()}.png`;
    link.click();
  };

  return (
    <div className="flex items-center flex-col grow pt-10 px-4">
      <div className="max-w-2xl w-full">
        {/* Header */}
        <h1 className="text-center mb-2">
          <span className="block text-4xl font-bold">🔥 ChainChart</span>
          <span className="block text-lg opacity-70 mt-1">
            Natural Language On-Chain Analytics for CLAWD
          </span>
        </h1>
        <p className="text-center text-sm opacity-50 mb-8">
          Ask a question about CLAWD on-chain activity. Get an AI-rendered chart. $1/query.
        </p>

        {/* Query Input */}
        <div className="mb-4">
          <textarea
            className="textarea textarea-bordered w-full h-24 text-base"
            placeholder="e.g. Show daily CLAWD burn volume over the last 30 days"
            value={query}
            onChange={e => setQuery(e.target.value)}
            disabled={isProcessing}
          />
        </div>

        {/* Payment Method Selector */}
        <div className="flex gap-4 mb-4 justify-center items-center">
          <label className="label cursor-pointer gap-2">
            <input
              type="radio"
              name="payment"
              className="radio radio-primary radio-sm"
              checked={paymentMethod === "clawd"}
              onChange={() => setPaymentMethod("clawd")}
              disabled={isProcessing}
            />
            <span className="label-text">
              Burn CLAWD (~$1)
              {priceData && paymentMethod === "clawd" && (
                <span className="text-xs opacity-60 ml-1">
                  ≈ {priceData.amount.toLocaleString(undefined, { maximumFractionDigits: 0 })} CLAWD
                </span>
              )}
            </span>
          </label>
          <label className="label cursor-pointer gap-2">
            <input
              type="radio"
              name="payment"
              className="radio radio-primary radio-sm"
              checked={paymentMethod === "x402"}
              onChange={() => setPaymentMethod("x402")}
              disabled={isProcessing}
            />
            <span className="label-text">USDC/ETH via x402 ($1)</span>
          </label>
        </div>

        {/* CLAWD Burn Details */}
        {paymentMethod === "clawd" && priceData && !isProcessing && step !== "success" && (
          <div className="bg-base-200 rounded-lg p-3 mb-4 text-sm">
            <div className="flex justify-between">
              <span className="opacity-70">CLAWD Price:</span>
              <span className="font-mono">${priceData.price.toFixed(8)}</span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-70">Burn (80% → 🔥):</span>
              <span className="font-mono">
                {priceData.burnAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} CLAWD
              </span>
            </div>
            <div className="flex justify-between">
              <span className="opacity-70">Creator (20%):</span>
              <span className="font-mono">
                {priceData.creatorAmount.toLocaleString(undefined, { maximumFractionDigits: 2 })} CLAWD
              </span>
            </div>
            <div className="divider my-1"></div>
            <div className="flex justify-between font-bold">
              <span>Total:</span>
              <span className="font-mono">
                {priceData.amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} CLAWD ≈ $1.00
              </span>
            </div>
          </div>
        )}

        {/* Action Button */}
        <div className="flex justify-center mb-6">
          {notConnected ? (
            <RainbowKitCustomConnectButton />
          ) : wrongNetwork ? (
            <button
              className="btn btn-primary btn-lg"
              onClick={() => switchChain({ chainId: BASE_CHAIN_ID })}
            >
              Switch to Base
            </button>
          ) : (
            <button
              className="btn btn-primary btn-lg gap-2"
              disabled={isProcessing || !query.trim()}
              onClick={handleSubmit}
            >
              {isProcessing ? (
                <>
                  <span className="loading loading-spinner loading-sm" />
                  {STEP_LABELS[step]}
                </>
              ) : paymentMethod === "clawd" ? (
                "🔥 Burn CLAWD & Generate Chart"
              ) : (
                "Generate Chart — $1"
              )}
            </button>
          )}
        </div>

        {/* Step Progress Indicator */}
        {isProcessing && (
          <div className="mb-6">
            <ul className="steps steps-vertical lg:steps-horizontal w-full text-xs">
              <li className={`step ${["fetching-price", "awaiting-burn", "burning", "verifying", "generating"].includes(step) ? "step-primary" : ""}`}>
                {paymentMethod === "clawd" ? "Fetch Price" : "Submit"}
              </li>
              {paymentMethod === "clawd" && (
                <li className={`step ${["burning", "verifying", "generating"].includes(step) ? "step-primary" : ""}`}>
                  Burn CLAWD
                </li>
              )}
              <li className={`step ${["verifying", "generating"].includes(step) ? "step-primary" : ""}`}>
                Verify Payment
              </li>
              <li className={`step ${step === "generating" ? "step-primary" : ""}`}>
                Render Chart
              </li>
            </ul>
          </div>
        )}

        {/* Example Prompts */}
        {step === "idle" && !chartImage && (
          <div className="mb-6">
            <p className="text-sm font-semibold mb-2 text-center opacity-70">Try an example:</p>
            <div className="flex flex-wrap gap-2 justify-center">
              {EXAMPLE_PROMPTS.map((prompt, i) => (
                <button
                  key={i}
                  className="btn btn-sm btn-outline"
                  onClick={() => setQuery(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Loading State */}
        {isProcessing && (
          <div className="text-center py-8">
            <span className="loading loading-spinner loading-lg" />
            <p className="mt-4 opacity-70">{STEP_LABELS[step]}</p>
          </div>
        )}

        {/* Chart Display */}
        {step === "success" && chartImage && (
          <div className="text-center">
            <div className="border border-base-300 rounded-xl overflow-hidden mb-4 bg-white shadow-lg">
              <img
                src={chartImage}
                alt="ChainChart result"
                className="w-full"
                style={{ imageRendering: "auto" }}
              />
            </div>
            <div className="flex gap-2 justify-center flex-wrap">
              <button className="btn btn-sm btn-outline gap-1" onClick={handleDownload}>
                ⬇ Download PNG
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={resetState}
              >
                ← New Query
              </button>
            </div>
          </div>
        )}

        {/* Error State */}
        {step === "error" && (
          <div className="alert alert-error mb-4 flex justify-between">
            <span className="text-sm">{errorMessage}</span>
            <button className="btn btn-sm btn-ghost" onClick={resetState}>
              Try Again
            </button>
          </div>
        )}

        {/* Footer */}
        <div className="text-center mt-12 text-sm opacity-50 pb-8">
          <p>
            CLAWD Token:{" "}
            <a
              href={`https://basescan.org/token/${CLAWD_TOKEN}`}
              target="_blank"
              rel="noopener noreferrer"
              className="link link-hover font-mono text-xs"
            >
              {CLAWD_TOKEN.slice(0, 6)}...{CLAWD_TOKEN.slice(-4)}
            </a>
          </p>
          <p>V1 covers ERC20 Transfer events only (burns, transfers, holder activity)</p>
          <p className="mt-1">DEX/LP analytics coming in V2</p>
        </div>
      </div>
    </div>
  );
};

export default Home;
