// Blockscout's next-page cursor; only these keys are forwarded upstream.
export const CURSOR_KEYS = ["block_number", "index", "items_count"] as const;

export const MAX_EXPLORER_PAGES = 5;

export const REQUIRED_TRANSFER_FIELDS = [
  "token.address_hash",
  "from.hash",
  "to.hash",
  "total.value",
  "transaction_hash",
  "log_index",
  "timestamp",
] as const;

export type HistoryToken = "MUSD" | "MEZO";
export type HistoryCursor = Record<string, string> | null;

export interface ExplorerTransfer {
  block_number: number;
  log_index: number;
  timestamp: string;
  method?: string | null;
  transaction_hash: string;
  from: { hash: string };
  to: { hash: string };
  // Blockscout renamed token.address to token.address_hash; accept either.
  token: { address_hash?: string; address?: string; symbol?: string };
  total: { value: string };
}

export interface ExplorerResponse {
  items?: ExplorerTransfer[];
  next_page_params?: Record<string, unknown> | null;
}

export interface WalletHistoryItem {
  hash: string;
  logIndex: number;
  timestamp: string;
  direction: "in" | "out";
  counterparty: string;
  token: HistoryToken;
  value: string; // raw base units as a string — never a float
  method: string | null;
}

export type ParsePageResult =
  | { ok: true; items: WalletHistoryItem[]; next: HistoryCursor }
  | { ok: false; keys: string[]; tokenKeys: string[] };

export type FetchHistoryResult =
  | { ok: true; items: WalletHistoryItem[]; next: HistoryCursor; pagesFetched: number }
  | { ok: false; reason: "format_changed"; keys: string[]; tokenKeys: string[] };

export function readCursor(nextPageParams?: Record<string, unknown> | null): HistoryCursor {
  if (!nextPageParams) return null;
  const entries = CURSOR_KEYS.flatMap((k) =>
    nextPageParams[k] != null ? [[k, String(nextPageParams[k])]] : [],
  );
  return entries.length > 0 ? Object.fromEntries(entries) : null;
}

function cursorSignature(cursor: HistoryCursor): string {
  if (!cursor) return "";
  return CURSOR_KEYS.map((k) => `${k}=${cursor[k] ?? ""}`).join("&");
}

export function getExplorerTokenAddress(transfer: ExplorerTransfer): string | null {
  const addr = transfer?.token?.address_hash ?? transfer?.token?.address;
  return typeof addr === "string" && addr.length > 0 ? addr : null;
}

export function parseExplorerPage(
  data: ExplorerResponse,
  accountAddress: string,
  tokens: ReadonlyMap<string, HistoryToken>,
): ParsePageResult {
  const rawItems = data.items ?? [];
  if (rawItems.length > 0 && rawItems.every((t) => getExplorerTokenAddress(t) === null)) {
    const first = rawItems[0] as unknown as Record<string, unknown> | null;
    const keys = first && typeof first === "object" ? Object.keys(first) : [];
    const tokenObj = first?.token;
    const tokenKeys =
      tokenObj && typeof tokenObj === "object" && !Array.isArray(tokenObj)
        ? Object.keys(tokenObj as Record<string, unknown>)
        : [];
    return { ok: false, keys, tokenKeys };
  }

  const me = accountAddress.toLowerCase();
  const items = rawItems.flatMap((t) => {
    const rawTokenAddress = getExplorerTokenAddress(t);
    const token = rawTokenAddress ? tokens.get(rawTokenAddress.toLowerCase()) : undefined;
    if (!token) return []; // other tokens in the wallet aren't ours to show
    const outgoing = t.from.hash.toLowerCase() === me;
    return [
      {
        hash: t.transaction_hash,
        logIndex: t.log_index,
        timestamp: t.timestamp,
        direction: outgoing ? ("out" as const) : ("in" as const),
        counterparty: outgoing ? t.to.hash : t.from.hash,
        token,
        value: t.total.value, // raw base units as a string — never a float
        method: t.method ?? null,
      },
    ];
  });

  return { ok: true, items, next: readCursor(data.next_page_params) };
}

export async function fetchWalletHistoryPages(opts: {
  apiUrl: string;
  address: string;
  initialCursor: HistoryCursor;
  tokens: ReadonlyMap<string, HistoryToken>;
  fetchImpl?: typeof fetch;
  maxPages?: number;
}): Promise<FetchHistoryResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const maxPages = opts.maxPages ?? MAX_EXPLORER_PAGES;
  let cursor = opts.initialCursor;
  const seenCursors = new Set<string>();
  let pagesFetched = 0;

  while (pagesFetched < maxPages) {
    const upstream = new URL(`${opts.apiUrl}/api/v2/addresses/${opts.address}/token-transfers`);
    upstream.searchParams.set("type", "ERC-20");
    if (cursor) {
      for (const key of CURSOR_KEYS) {
        const v = cursor[key];
        if (v && /^\d+$/.test(v)) upstream.searchParams.set(key, v);
      }
      seenCursors.add(cursorSignature(cursor));
    }

    const res = await fetchImpl(upstream, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`explorer responded ${res.status}`);
    const data = (await res.json()) as ExplorerResponse;
    pagesFetched += 1;

    const parsed = parseExplorerPage(data, opts.address, opts.tokens);
    if (!parsed.ok) {
      return { ok: false, reason: "format_changed", keys: parsed.keys, tokenKeys: parsed.tokenKeys };
    }

    if (parsed.items.length > 0 || !parsed.next) {
      return { ok: true, items: parsed.items, next: parsed.next, pagesFetched };
    }

    const nextSig = cursorSignature(parsed.next);
    if (seenCursors.has(nextSig)) {
      return { ok: true, items: [], next: null, pagesFetched };
    }
    cursor = parsed.next;
  }

  return { ok: true, items: [], next: cursor, pagesFetched };
}

export function validateExplorerTransferSchema(item: unknown): string[] {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return [...REQUIRED_TRANSFER_FIELDS];
  }
  const obj = item as Record<string, unknown>;
  const missing: string[] = [];

  for (const field of REQUIRED_TRANSFER_FIELDS) {
    const parts = field.split(".");
    let cur: unknown = obj;
    for (const part of parts) {
      if (cur && typeof cur === "object" && !Array.isArray(cur) && part in (cur as Record<string, unknown>)) {
        cur = (cur as Record<string, unknown>)[part];
      } else {
        cur = undefined;
        break;
      }
    }
    if (cur === undefined || cur === null || cur === "") {
      missing.push(field);
    }
  }

  return missing;
}
