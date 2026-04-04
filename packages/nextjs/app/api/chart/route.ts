import { NextRequest, NextResponse } from "next/server";
import { generateChartSpec, isOutOfScope } from "~~/lib/ai";
import { fetchCLAWDTransfers } from "~~/lib/alchemy";
import { processTransferData, renderChart } from "~~/lib/chart";
import { verifyPayment } from "~~/lib/payments";
import { getCached, setCache } from "~~/lib/cache";
import { DEAD_ADDRESS } from "~~/lib/constants";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { query, paymentMethod, paymentProof, burnTxHash, creatorTxHash } = body;

    if (!query || typeof query !== "string" || query.length > 500) {
      return NextResponse.json({ error: "Invalid query (max 500 chars)" }, { status: 400 });
    }

    // Check out-of-scope
    if (isOutOfScope(query)) {
      return NextResponse.json({
        error: "This query involves DEX/LP data which is out of scope for V1. ChainChart V1 covers ERC20 Transfer events only. DEX analytics coming in V2!",
      }, { status: 400 });
    }

    // Verify payment
    const paymentResult = await verifyPayment({
      method: paymentMethod || "x402",
      txHash: paymentProof,
      burnTxHash,
      creatorTxHash,
      token: paymentProof,
    });

    if (!paymentResult.valid) {
      return NextResponse.json({ error: paymentResult.error || "Payment invalid" }, { status: 402 });
    }

    // Check cache
    const cached = await getCached(query);
    if (cached) {
      return NextResponse.json({ chart: cached, cached: true });
    }

    // Generate chart spec via AI
    const spec = await generateChartSpec(query);

    // Calculate block range from time range
    const now = Date.now();
    const msPerDay = 86400000;
    const fromTime = now - spec.dataQuery.timeRange.days * msPerDay;

    // Fetch CLAWD transfer data from Alchemy
    const transfers = await fetchCLAWDTransfers({
      ...(spec.dataQuery.type === "burns" && { toAddress: DEAD_ADDRESS }),
    });

    // Filter by time range
    const filteredTransfers = transfers.filter(t => {
      const ts = new Date(t.metadata.blockTimestamp).getTime();
      return ts >= fromTime;
    });

    // Process data for chart
    const chartData = processTransferData(filteredTransfers as any, spec);

    if (chartData.values.length === 0) {
      return NextResponse.json({
        error: "No data found for this query. Try a broader time range or different query.",
      }, { status: 404 });
    }

    // Render chart
    const chartImage = await renderChart(chartData, spec);

    // Cache result
    await setCache(query, chartImage);

    return NextResponse.json({ chart: chartImage, spec, cached: false });
  } catch (e: any) {
    console.error("[api/chart] Error:", e);
    return NextResponse.json(
      { error: e.message || "Internal server error" },
      { status: 500 },
    );
  }
}
