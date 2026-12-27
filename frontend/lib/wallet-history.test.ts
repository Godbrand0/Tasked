import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MAX_EXPLORER_PAGES,
  REQUIRED_TRANSFER_FIELDS,
  fetchWalletHistoryPages,
  parseExplorerPage,
  validateExplorerTransferSchema,
  type ExplorerTransfer,
  type HistoryToken,
} from "./wallet-history";

const ME = "0x1111111111111111111111111111111111111111";
const OTHER = "0x2222222222222222222222222222222222222222";
const MUSD = "0xdD468A1DDc392dcdbEf6db6e34E89AA338F9F186";
const OTHER_TOKEN = "0x3333333333333333333333333333333333333333";

const TOKENS = new Map<string, HistoryToken>([[MUSD.toLowerCase(), "MUSD"]]);

function makeTransfer(overrides: Partial<ExplorerTransfer> = {}): ExplorerTransfer {
  return {
    block_number: 100,
    log_index: 1,
    timestamp: "2026-12-22T08:47:34.000000Z",
    method: "transfer",
    transaction_hash: "0xabc",
    from: { hash: OTHER },
    to: { hash: ME },
    token: { address_hash: MUSD, symbol: "MUSD" },
    total: { value: "1000000000000000000" },
    ...overrides,
  };
}

describe("parseExplorerPage", () => {
  it("accepts token.address_hash and preserves raw string value", () => {
    const res = parseExplorerPage({ items: [makeTransfer()] }, ME, TOKENS);
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].token, "MUSD");
    assert.equal(res.items[0].direction, "in");
    assert.equal(res.items[0].value, "1000000000000000000");
  });

  it("falls back to legacy token.address", () => {
    const res = parseExplorerPage(
      { items: [makeTransfer({ token: { address: MUSD, symbol: "MUSD" } })] },
      ME,
      TOKENS,
    );
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].token, "MUSD");
  });

  it("detects unrecognised format when transfers have no readable token address", () => {
    const res = parseExplorerPage(
      {
        items: [
          makeTransfer({
            token: { contract_address: MUSD } as unknown as ExplorerTransfer["token"],
          }),
        ],
      },
      ME,
      TOKENS,
    );
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.ok(res.keys.includes("token"));
    assert.deepEqual(res.tokenKeys, ["contract_address"]);
  });

  it("treats an empty items array as valid empty history", () => {
    const res = parseExplorerPage({ items: [], next_page_params: null }, ME, TOKENS);
    assert.deepEqual(res, { ok: true, items: [], next: null });
  });

  it("treats valid non-MUSD/MEZO transfers as empty page with cursor", () => {
    const res = parseExplorerPage(
      {
        items: [makeTransfer({ token: { address_hash: OTHER_TOKEN, symbol: "OTHER" } })],
        next_page_params: { block_number: 99, index: 2, items_count: 50 },
      },
      ME,
      TOKENS,
    );
    assert.deepEqual(res, {
      ok: true,
      items: [],
      next: { block_number: "99", index: "2", items_count: "50" },
    });
  });
});

describe("fetchWalletHistoryPages", () => {
  it("fetches subsequent pages when page 1 contains only other tokens", async () => {
    const seenUrls: string[] = [];
    const pages = [
      {
        items: [makeTransfer({ token: { address_hash: OTHER_TOKEN } })],
        next_page_params: { block_number: 99, index: 5, items_count: 50 },
      },
      {
        items: [makeTransfer({ transaction_hash: "0xmusd", block_number: 50 })],
        next_page_params: { block_number: 49, index: 1, items_count: 100 },
      },
    ];
    const fetchImpl: typeof fetch = async (input) => {
      seenUrls.push(String(input));
      const body = pages[seenUrls.length - 1];
      return new Response(JSON.stringify(body), { status: 200 });
    };

    const res = await fetchWalletHistoryPages({
      apiUrl: "https://api.explorer.mezo.org",
      address: ME,
      initialCursor: null,
      tokens: TOKENS,
      fetchImpl,
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(res.pagesFetched, 2);
    assert.equal(res.items.length, 1);
    assert.equal(res.items[0].hash, "0xmusd");
    assert.deepEqual(res.next, { block_number: "49", index: "1", items_count: "100" });
    assert.match(seenUrls[1], /block_number=99/);
    assert.match(seenUrls[1], /index=5/);
    assert.match(seenUrls[1], /items_count=50/);
  });

  it("caps page fetches at MAX_EXPLORER_PAGES", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          items: [makeTransfer({ token: { address_hash: OTHER_TOKEN } })],
          next_page_params: { block_number: 100 - calls, index: 1, items_count: calls * 50 },
        }),
        { status: 200 },
      );
    };

    const res = await fetchWalletHistoryPages({
      apiUrl: "https://api.explorer.mezo.org",
      address: ME,
      initialCursor: null,
      tokens: TOKENS,
      fetchImpl,
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(calls, MAX_EXPLORER_PAGES);
    assert.equal(res.pagesFetched, MAX_EXPLORER_PAGES);
    assert.equal(res.items.length, 0);
    assert.ok(res.next);
  });

  it("stops if the explorer repeats the same cursor", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          items: [makeTransfer({ token: { address_hash: OTHER_TOKEN } })],
          next_page_params: { block_number: 99, index: 1, items_count: 50 },
        }),
        { status: 200 },
      );
    };

    const res = await fetchWalletHistoryPages({
      apiUrl: "https://api.explorer.mezo.org",
      address: ME,
      initialCursor: null,
      tokens: TOKENS,
      fetchImpl,
    });
    assert.equal(res.ok, true);
    if (!res.ok) return;
    assert.equal(calls, 2);
    assert.equal(res.next, null);
  });

  it("reports format_changed if a later page drops token addresses", async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(
          JSON.stringify({
            items: [makeTransfer({ token: { address_hash: OTHER_TOKEN } })],
            next_page_params: { block_number: 99, index: 1, items_count: 50 },
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ items: [{ token: { id: "renamed" } }] }),
        { status: 200 },
      );
    };

    const res = await fetchWalletHistoryPages({
      apiUrl: "https://api.explorer.mezo.org",
      address: ME,
      initialCursor: null,
      tokens: TOKENS,
      fetchImpl,
    });
    assert.equal(res.ok, false);
    if (res.ok) return;
    assert.equal(res.reason, "format_changed");
    assert.deepEqual(res.tokenKeys, ["id"]);
  });
});

describe("validateExplorerTransferSchema", () => {
  it("passes when all required fields are present", () => {
    assert.deepEqual(validateExplorerTransferSchema(makeTransfer()), []);
  });

  it("flags each missing required field", () => {
    const missing = validateExplorerTransferSchema({
      token: { address: MUSD }, // missing address_hash
      from: {},
      to: {},
      total: {},
    });
    assert.deepEqual(missing, [...REQUIRED_TRANSFER_FIELDS]);
  });
});
