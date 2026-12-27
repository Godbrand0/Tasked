import { validateExplorerTransferSchema } from "../lib/wallet-history";

// Default to the public Taskify governance Safe address from lib/constants.ts.
const DEFAULT_ADDRESS = "0xcfeC02DfC63FcA293b5F9c2856bb1370965D2a31";
const API_URL = process.env.MEZO_EXPLORER_API_URL ?? "https://api.explorer.mezo.org";
const address = process.argv[2] ?? DEFAULT_ADDRESS;

async function main() {
  const url = `${API_URL}/api/v2/addresses/${address}/token-transfers?type=ERC-20`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    console.error(`[check-explorer-schema] HTTP ${res.status} from ${url}`);
    process.exit(1);
  }
  const data = (await res.json()) as { items?: unknown[] };
  if (!Array.isArray(data.items) || data.items.length === 0) {
    console.error(`[check-explorer-schema] No transfers returned for ${address}`);
    process.exit(1);
  }

  const missing = validateExplorerTransferSchema(data.items[0]);
  if (missing.length > 0) {
    console.error(`[check-explorer-schema] Missing required fields: ${missing.join(", ")}`);
    process.exit(1);
  }

  console.log(`[check-explorer-schema] OK (${data.items.length} transfers checked for ${address})`);
}

main().catch((err) => {
  console.error("[check-explorer-schema] Failed:", err);
  process.exit(1);
});
