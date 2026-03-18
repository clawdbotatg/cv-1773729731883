import { CLAWD_TOKEN, ALCHEMY_BASE_RPC, MAX_DATA_POINTS } from "./constants";

interface AlchemyTransfer {
  from: string;
  to: string;
  value: number | null;
  blockNum: string;
  hash: string;
  metadata: { blockTimestamp: string };
  asset: string;
  category: string;
}

interface TransferQuery {
  fromBlock?: string;
  toBlock?: string;
  fromAddress?: string;
  toAddress?: string;
  maxCount?: string;
}

export async function fetchCLAWDTransfers(params: TransferQuery = {}): Promise<AlchemyTransfer[]> {
  const allTransfers: AlchemyTransfer[] = [];
  let pageKey: string | undefined;

  do {
    const body: any = {
      id: 1,
      jsonrpc: "2.0",
      method: "alchemy_getAssetTransfers",
      params: [{
        fromBlock: params.fromBlock || "0x0",
        toBlock: params.toBlock || "latest",
        contractAddresses: [CLAWD_TOKEN],
        category: ["erc20"],
        withMetadata: true,
        maxCount: "0x3e8", // 1000 per page
        order: "desc",
        ...(params.fromAddress && { fromAddress: params.fromAddress }),
        ...(params.toAddress && { toAddress: params.toAddress }),
        ...(pageKey && { pageKey }),
      }],
    };

    const res = await fetch(ALCHEMY_BASE_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    if (!res.ok) throw new Error(`Alchemy RPC error: ${res.status}`);

    const data = await res.json();
    if (data.error) throw new Error(`Alchemy error: ${data.error.message}`);

    const transfers = data.result?.transfers || [];
    allTransfers.push(...transfers);
    pageKey = data.result?.pageKey;

    // Hard cap
    if (allTransfers.length >= MAX_DATA_POINTS) {
      return allTransfers.slice(0, MAX_DATA_POINTS);
    }
  } while (pageKey);

  return allTransfers;
}
