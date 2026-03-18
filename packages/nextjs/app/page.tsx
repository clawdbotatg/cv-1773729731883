"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import type { NextPage } from "next";
import { RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";
import { useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useSwitchChain } from "wagmi";

const EXAMPLE_PROMPTS = [
  "Show daily CLAWD burn volume over the last 30 days",
  "Top 10 CLAWD holders by transfer volume this week",
  "CLAWD transfers per hour for the last 24 hours",
  "Largest single CLAWD transfers in the last 7 days",
  "Number of unique CLAWD senders vs receivers per day",
];

const CLAWD_TOKEN = "0x9f86dB9fc6f7c9408e8Fda3Ff8ce4e78ac7a6b07";
const BASE_CHAIN_ID = 8453;

type ChartState = "idle" | "loading" | "success" | "error";

const Home: NextPage = () => {
  const { address: connectedAddress, chain } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const { switchChain } = useSwitchChain();

  const [query, setQuery] = useState("");
  const [chartState, setChartState] = useState<ChartState>("idle");
  const [chartImage, setChartImage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<"x402" | "clawd">("x402");
  const [isProcessing, setIsProcessing] = useState(false);

  const notConnected = !connectedAddress;
  const wrongNetwork = chain?.id !== BASE_CHAIN_ID;

  const handleSubmit = async () => {
    if (!query.trim()) return;
    setIsProcessing(true);
    setChartState("loading");
    setErrorMessage(null);
    setChartImage(null);

    try {
      // TODO: Implement payment verification
      // For now, call the API route directly (mock payment)
      const res = await fetch("/api/chart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: query.trim(),
          paymentMethod,
          // TODO: Add payment proof (txHash or x402 token)
          paymentProof: "mock",
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: "Unknown error" }));
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      setChartImage(data.chart);
      setChartState("success");
    } catch (e: any) {
      setErrorMessage(e.message || "Failed to generate chart");
      setChartState("error");
    } finally {
      setIsProcessing(false);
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
        <h1 className="text-center mb-2">
          <span className="block text-4xl font-bold">ChainChart</span>
          <span className="block text-lg opacity-70">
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
        <div className="flex gap-2 mb-4 justify-center">
          <label className="label cursor-pointer gap-2">
            <input
              type="radio"
              name="payment"
              className="radio radio-primary radio-sm"
              checked={paymentMethod === "x402"}
              onChange={() => setPaymentMethod("x402")}
              disabled={isProcessing}
            />
            <span className="label-text">USDC/ETH ($1)</span>
          </label>
          <label className="label cursor-pointer gap-2">
            <input
              type="radio"
              name="payment"
              className="radio radio-primary radio-sm"
              checked={paymentMethod === "clawd"}
              onChange={() => setPaymentMethod("clawd")}
              disabled={isProcessing}
            />
            <span className="label-text">Burn CLAWD (~$1)</span>
          </label>
        </div>

        {/* Four-State Button Flow */}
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
              className="btn btn-primary btn-lg"
              disabled={isProcessing || !query.trim()}
              onClick={handleSubmit}
            >
              {isProcessing ? (
                <>
                  <span className="loading loading-spinner loading-sm" />
                  Generating Chart...
                </>
              ) : (
                "Generate Chart — $1"
              )}
            </button>
          )}
        </div>

        {/* Example Prompts */}
        {chartState === "idle" && (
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
        {chartState === "loading" && (
          <div className="text-center py-12">
            <span className="loading loading-spinner loading-lg" />
            <p className="mt-4 opacity-70">Fetching on-chain data & rendering chart...</p>
          </div>
        )}

        {/* Success State */}
        {chartState === "success" && chartImage && (
          <div className="text-center">
            <div className="border border-base-300 rounded-xl overflow-hidden mb-4">
              <img src={chartImage} alt="ChainChart result" className="w-full" />
            </div>
            <div className="flex gap-2 justify-center">
              <button className="btn btn-sm btn-outline" onClick={handleDownload}>
                ⬇ Download PNG
              </button>
              <button
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setChartState("idle");
                  setChartImage(null);
                }}
              >
                Not what you expected? Rephrase →
              </button>
            </div>
          </div>
        )}

        {/* Error State */}
        {chartState === "error" && (
          <div className="alert alert-error mb-4">
            <span>{errorMessage}</span>
            <button
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setChartState("idle");
                setErrorMessage(null);
              }}
            >
              Try Again
            </button>
          </div>
        )}

        {/* Token info */}
        <div className="text-center mt-12 text-sm opacity-50">
          <p>CLAWD Token: <code className="text-xs">{CLAWD_TOKEN}</code></p>
          <p>V1 covers ERC20 Transfer events only (burns, transfers, holder activity)</p>
          <p className="mt-1">DEX/LP analytics coming in V2</p>
        </div>
      </div>
    </div>
  );
};

export default Home;
