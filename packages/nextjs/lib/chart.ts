/**
 * Chart rendering for ChainChart.
 * Uses chart.js with node-canvas to generate base64 PNG server-side.
 *
 * TODO: Install canvas + chart.js deps:
 *   yarn add chart.js chartjs-node-canvas
 *
 * For now, generates a simple SVG-based chart as fallback.
 */

import { ChartSpec } from "./ai";
import { DEAD_ADDRESS } from "./constants";

interface TransferData {
  from: string;
  to: string;
  value: number | null;
  blockNum: string;
  metadata: { blockTimestamp: string };
}

export interface ChartData {
  labels: string[];
  values: number[];
}

/**
 * Process raw transfer data according to the chart spec.
 */
export function processTransferData(transfers: TransferData[], spec: ChartSpec): ChartData {
  const { type, groupBy, limit, sortBy, sortOrder } = spec.dataQuery;

  // Filter by type
  let filtered = transfers;
  if (type === "burns") {
    filtered = transfers.filter(t => t.to?.toLowerCase() === DEAD_ADDRESS.toLowerCase());
  }

  // Group by time period
  const groups = new Map<string, number>();

  for (const t of filtered) {
    const date = new Date(t.metadata.blockTimestamp);
    let key: string;

    if (groupBy === "hour") {
      key = `${date.toISOString().slice(0, 13)}:00`;
    } else if (groupBy === "week") {
      const weekStart = new Date(date);
      weekStart.setDate(date.getDate() - date.getDay());
      key = weekStart.toISOString().slice(0, 10);
    } else {
      key = date.toISOString().slice(0, 10);
    }

    if (type === "holders") {
      // Count unique addresses
      const addrKey = `${key}:${t.from}`;
      if (!groups.has(addrKey)) {
        groups.set(key, (groups.get(key) || 0) + 1);
      }
    } else if (type === "volume") {
      groups.set(key, (groups.get(key) || 0) + (t.value || 0));
    } else {
      // Count transfers or burns
      groups.set(key, (groups.get(key) || 0) + (type === "burns" ? (t.value || 0) : 1));
    }
  }

  let entries = Array.from(groups.entries());

  if (sortBy === "value") {
    entries.sort((a, b) => sortOrder === "desc" ? b[1] - a[1] : a[1] - b[1]);
  } else {
    entries.sort((a, b) => a[0].localeCompare(b[0]));
  }

  if (limit) {
    entries = entries.slice(0, limit);
  }

  return {
    labels: entries.map(([k]) => k),
    values: entries.map(([, v]) => v),
  };
}

/**
 * Render chart to base64 PNG.
 * Tries chart.js + node-canvas first, falls back to SVG.
 */
export async function renderChart(data: ChartData, spec: ChartSpec): Promise<string> {
  try {
    // Try chart.js + chartjs-node-canvas
    const { ChartJSNodeCanvas } = await import("chartjs-node-canvas");
    const width = 800;
    const height = 400;
    const chartJSNodeCanvas = new ChartJSNodeCanvas({ width, height, backgroundColour: "white" });

    const configuration: any = {
      type: spec.chartType,
      data: {
        labels: data.labels,
        datasets: [{
          label: spec.title,
          data: data.values,
          backgroundColor: spec.chartType === "pie" || spec.chartType === "doughnut"
            ? data.values.map((_, i) => `hsl(${(i * 360) / data.values.length}, 70%, 60%)`)
            : "rgba(99, 102, 241, 0.7)",
          borderColor: "rgba(99, 102, 241, 1)",
          borderWidth: 1,
          fill: spec.chartType === "line",
        }],
      },
      options: {
        responsive: false,
        plugins: {
          title: { display: true, text: spec.title, font: { size: 18 } },
          subtitle: { display: true, text: "ChainChart by CLAWD", font: { size: 10 }, color: "#999" },
        },
        scales: spec.chartType === "line" || spec.chartType === "bar" ? {
          x: { title: { display: true, text: spec.xLabel } },
          y: { title: { display: true, text: spec.yLabel }, beginAtZero: true },
        } : undefined,
      },
    };

    const buffer = await chartJSNodeCanvas.renderToBuffer(configuration);
    return `data:image/png;base64,${buffer.toString("base64")}`;
  } catch {
    // Fallback: generate simple SVG chart
    return renderSVGChart(data, spec);
  }
}

function renderSVGChart(data: ChartData, spec: ChartSpec): string {
  const w = 800, h = 400, pad = 60;
  const maxVal = Math.max(...data.values, 1);
  const barWidth = Math.max(2, (w - pad * 2) / data.values.length - 2);

  let bars = "";
  data.values.forEach((v, i) => {
    const barH = ((v / maxVal) * (h - pad * 2));
    const x = pad + i * ((w - pad * 2) / data.values.length);
    const y = h - pad - barH;
    bars += `<rect x="${x}" y="${y}" width="${barWidth}" height="${barH}" fill="#6366f1" rx="2"/>`;
  });

  // X-axis labels (show every Nth)
  let labels = "";
  const step = Math.max(1, Math.floor(data.labels.length / 10));
  data.labels.forEach((l, i) => {
    if (i % step === 0) {
      const x = pad + i * ((w - pad * 2) / data.values.length) + barWidth / 2;
      labels += `<text x="${x}" y="${h - 10}" text-anchor="middle" font-size="10" fill="#666">${l.slice(5)}</text>`;
    }
  });

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="${w}" height="${h}" fill="white"/>
    <text x="${w / 2}" y="25" text-anchor="middle" font-size="16" font-weight="bold" fill="#333">${spec.title}</text>
    <text x="${w / 2}" y="42" text-anchor="middle" font-size="10" fill="#999">ChainChart by CLAWD</text>
    <text x="${pad}" y="${h - pad + 30}" font-size="11" fill="#666">${spec.xLabel}</text>
    <text x="15" y="${pad}" font-size="11" fill="#666" transform="rotate(-90, 15, ${h / 2})">${spec.yLabel}</text>
    <line x1="${pad}" y1="${h - pad}" x2="${w - pad}" y2="${h - pad}" stroke="#ddd" stroke-width="1"/>
    <line x1="${pad}" y1="${pad}" x2="${pad}" y2="${h - pad}" stroke="#ddd" stroke-width="1"/>
    ${bars}
    ${labels}
  </svg>`;

  const b64 = Buffer.from(svg).toString("base64");
  return `data:image/svg+xml;base64,${b64}`;
}
