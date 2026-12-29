import { rateLimit } from "@/lib/rate-limit";
import { NextRequest, NextResponse } from "next/server";
import { RESULT_COOKIE } from "@/lib/oauth-flow";

// Hands an OAuth callback's result (see lib/oauth-flow.ts) to the page that
// started the flow, once: the cookie is cleared on read. The cookie is
// httpOnly and scoped to this path, so the tokens in it never sit in a URL.
// POST so a cross-site <img> or link can't consume it.
export async function POST(req: NextRequest) {
  const limited = await rateLimit(req, "oauth-result", 30, 60);
  if (limited) return limited;
  const raw = req.cookies.get(RESULT_COOKIE)?.value;
  let result: Record<string, unknown> | null = null;
  if (raw) {
    try {
      result = JSON.parse(Buffer.from(raw, "base64").toString());
    } catch {
      result = null;
    }
  }
  const res = NextResponse.json({ result }, { headers: { "Cache-Control": "no-store" } });
  res.cookies.set(RESULT_COOKIE, "", { httpOnly: true, secure: true, sameSite: "lax", maxAge: 0, path: "/api/auth/result" });
  return res;
}
