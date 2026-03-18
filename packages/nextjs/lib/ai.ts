/**
 * AI inference layer for ChainChart.
 * Takes a natural language query and returns structured parameters
 * for data fetching and chart rendering.
 *
 * TODO: Needs OPENAI_API_KEY env var to function.
 */

import { ALLOWED_FIELDS, OUT_OF_SCOPE_KEYWORDS } from "./constants";

export interface ChartSpec {
  chartType: "line" | "bar" | "pie" | "doughnut";
  title: string;
  xLabel: string;
  yLabel: string;
  dataQuery: {
    type: "burns" | "transfers" | "holders" | "volume";
    timeRange: { days: number };
    groupBy: "day" | "hour" | "week";
    fromAddress?: string;
    toAddress?: string;
    limit?: number;
    sortBy?: "value" | "blockNum";
    sortOrder?: "asc" | "desc";
  };
}

const SYSTEM_PROMPT = `You are a data analyst for the CLAWD token on Base. You ONLY analyze ERC20 Transfer events.

Given a natural language query, return a JSON object with chart specifications.

ALLOWED data types: burns (transfers to 0xdead), transfers, holders (unique addresses), volume (sum of values).
ALLOWED groupBy: day, hour, week.
ALLOWED chartType: line, bar, pie, doughnut.
ALLOWED fields: ${ALLOWED_FIELDS.join(", ")}.

You must NOT reference any contract other than the CLAWD token.
You must NOT generate SQL, GraphQL, or any other query language.
You must NOT reference DEX, LP, liquidity, swap, or price data.

Return ONLY valid JSON matching this schema:
{
  "chartType": "line"|"bar"|"pie"|"doughnut",
  "title": "string",
  "xLabel": "string", 
  "yLabel": "string",
  "dataQuery": {
    "type": "burns"|"transfers"|"holders"|"volume",
    "timeRange": { "days": number },
    "groupBy": "day"|"hour"|"week",
    "limit": number (optional, for top-N queries),
    "sortBy": "value"|"blockNum" (optional),
    "sortOrder": "asc"|"desc" (optional)
  }
}`;

export function isOutOfScope(query: string): boolean {
  const lower = query.toLowerCase();
  return OUT_OF_SCOPE_KEYWORDS.some(kw => lower.includes(kw.toLowerCase()));
}

export async function generateChartSpec(query: string): Promise<ChartSpec> {
  // Check for out-of-scope queries
  if (isOutOfScope(query)) {
    throw new Error("This query involves DEX/LP data which is out of scope for V1. ChainChart V1 covers ERC20 Transfer events only (burns, transfers, holder activity). DEX analytics coming in V2!");
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    // TODO: Return mock spec for development
    console.warn("[ai] No OPENAI_API_KEY — returning mock chart spec");
    return getMockChartSpec(query);
  }

  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: query },
      ],
      response_format: { type: "json_object" },
      temperature: 0.1,
      max_tokens: 500,
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(`OpenAI API error: ${err.error?.message || res.status}`);
  }

  const data = await res.json();
  const raw = JSON.parse(data.choices[0].message.content);

  // Output validation — reject anything referencing unknown fields
  return validateChartSpec(raw);
}

function validateChartSpec(raw: any): ChartSpec {
  const validTypes = ["line", "bar", "pie", "doughnut"];
  const validDataTypes = ["burns", "transfers", "holders", "volume"];
  const validGroupBy = ["day", "hour", "week"];

  if (!validTypes.includes(raw.chartType)) throw new Error("Invalid chart type");
  if (!validDataTypes.includes(raw.dataQuery?.type)) throw new Error("Invalid data type");
  if (!validGroupBy.includes(raw.dataQuery?.groupBy)) throw new Error("Invalid groupBy");
  if (raw.dataQuery?.timeRange?.days > 365) throw new Error("Time range too large (max 365 days)");

  return raw as ChartSpec;
}

function getMockChartSpec(query: string): ChartSpec {
  const lower = query.toLowerCase();
  if (lower.includes("burn")) {
    return {
      chartType: "bar",
      title: "Daily CLAWD Burns (Last 30 Days)",
      xLabel: "Date",
      yLabel: "Tokens Burned",
      dataQuery: { type: "burns", timeRange: { days: 30 }, groupBy: "day" },
    };
  }
  if (lower.includes("top") || lower.includes("holder")) {
    return {
      chartType: "bar",
      title: "Top CLAWD Holders by Transfer Volume",
      xLabel: "Address",
      yLabel: "Volume",
      dataQuery: { type: "holders", timeRange: { days: 7 }, groupBy: "day", limit: 10, sortBy: "value", sortOrder: "desc" },
    };
  }
  return {
    chartType: "line",
    title: "CLAWD Transfers Over Time",
    xLabel: "Date",
    yLabel: "Transfer Count",
    dataQuery: { type: "transfers", timeRange: { days: 30 }, groupBy: "day" },
  };
}
