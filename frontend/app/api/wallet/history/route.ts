import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { MUSD_ADDRESS, MEZO_ADDRESS } from "@/lib/taskify";
import { MEZO_IS_TESTNET } from "@/lib/constants";
import {
  CURSOR_KEYS,
  fetchWalletHistoryPages,
  readCursor,
  type HistoryToken,
} from "@/lib/wallet-history";

// MUSD / MEZO transfer history for /wallet, proxied from Mezo's Blockscout API.
// Proxied rather than called from the browser so we don't depend on the
// explorer's CORS policy and can cache briefly. Reading Transfer logs straight
// off the public RPC is unreliable (it sheds load — see app/providers.tsx).
//
// The explorer API lives on its own host (api.explorer.mezo.org), not the UI
// host. Testnet has no default here: set MEZO_EXPLORER_API_URL to enable it.

const API_URL =
  process.env.MEZO_EXPLORER_API_URL ?? (MEZO_IS_TESTNET ? "" : "https://api.explorer.mezo.org");

const TOKENS = new Map<string, HistoryToken>();
if (MUSD_ADDRESS) TOKENS.set(MUSD_ADDRESS.toLowerCase(), "MUSD");
if (MEZO_ADDRESS) TOKENS.set(MEZO_ADDRESS.toLowerCase(), "MEZO");

export async function GET(req: NextRequest) {
  if (!API_URL) return NextResponse.json({ error: "Transfer history isn't available on this network." }, { status: 503 });

  const rawAddress = req.nextUrl.searchParams.get("address") ?? "";
  if (!isAddress(rawAddress)) return NextResponse.json({ error: "A valid address is required" }, { status: 400 });
  const address = getAddress(rawAddress);

  const rawCursor: Record<string, unknown> = {};
  for (const key of CURSOR_KEYS) {
    const v = req.nextUrl.searchParams.get(key);
    if (v && /^\d+$/.test(v)) rawCursor[key] = v;
  }

  try {
    const result = await fetchWalletHistoryPages({
      apiUrl: API_URL,
      address,
      initialCursor: readCursor(rawCursor),
      tokens: TOKENS,
    });
    if (!result.ok) {
      console.error("[wallet-history] explorer format changed", {
        keys: result.keys,
        tokenKeys: result.tokenKeys,
      });
      return NextResponse.json(
        { error: "Couldn't load history right now — the explorer response format changed." },
        { status: 502 },
      );
    }

    return NextResponse.json(
      { items: result.items, next: result.next },
      { headers: { "Cache-Control": "private, max-age=10" } }, // private: it's per-address, keep it out of shared caches
    );
  } catch (err) {
    console.error("[wallet-history] explorer request failed:", err);
    return NextResponse.json({ error: "Couldn't load history right now — try again shortly." }, { status: 502 });
  }
}
