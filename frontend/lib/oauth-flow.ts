import "server-only";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";

// Shared plumbing for the Google / GitHub / X OAuth round-trips.
//
// - `state`: a random value stored in an httpOnly cookie when the flow starts
//   and checked on the callback, so a callback link someone else started
//   (with their own account) is rejected instead of silently signing the
//   visitor in as them.
// - The wallet the flow was started for is kept in a cookie too, and the
//   tokens the callback mints are bound to it (see lib/link-proof.ts and
//   lib/gas-grant.ts).
// - Results (link proof, gas grant, profile fields) go back in a short-lived
//   httpOnly cookie that only /api/auth/result can read, never in the
//   redirect URL, where they'd end up in server logs and browser history.

export type OAuthProvider = "google" | "github" | "x";

const COOKIE_OPTS = { httpOnly: true, secure: true, sameSite: "lax" as const, maxAge: 600, path: "/" };
export const RESULT_COOKIE = "oauth_result";
const RESULT_PATH = "/api/auth/result";

export function safeReturnTo(raw: string | null | undefined, fallback: string): string {
  const v = raw ?? "";
  return v.startsWith("/") && !v.startsWith("//") ? v : fallback;
}

function base64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Appends `key=value` to a same-origin path that may already have a query. */
export function withParam(path: string, key: string, value: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}${key}=${encodeURIComponent(value)}`;
}

/**
 * Starts a flow: validates the `address` and `return_to` query params and
 * returns a fresh `state`, or a redirect back with `<provider>_error=no_wallet`.
 * Call setStartCookies on the redirect you build to the provider.
 */
export function beginOAuth(
  req: NextRequest,
  provider: OAuthProvider,
  fallbackReturnTo: string,
): { state: string; returnTo: string; address: string } | { error: NextResponse } {
  const returnTo = safeReturnTo(req.nextUrl.searchParams.get("return_to"), fallbackReturnTo);
  const rawAddress = req.nextUrl.searchParams.get("address") ?? "";
  if (!isAddress(rawAddress)) {
    return { error: NextResponse.redirect(new URL(withParam(returnTo, `${provider}_error`, "no_wallet"), req.url)) };
  }
  return { state: base64url(crypto.randomBytes(16)), returnTo, address: getAddress(rawAddress).toLowerCase() };
}

export function setStartCookies(res: NextResponse, provider: OAuthProvider, s: { state: string; returnTo: string; address: string }) {
  res.cookies.set(`${provider}_oauth_state`, s.state, COOKIE_OPTS);
  res.cookies.set(`${provider}_oauth_return_to`, s.returnTo, COOKIE_OPTS);
  res.cookies.set(`${provider}_oauth_address`, s.address, COOKIE_OPTS);
}

/** Reads the cookies set by setStartCookies and checks the callback's `state`. */
export function readCallback(req: NextRequest, provider: OAuthProvider, fallbackReturnTo: string) {
  const returnTo = safeReturnTo(req.cookies.get(`${provider}_oauth_return_to`)?.value, fallbackReturnTo);
  const cookieState = req.cookies.get(`${provider}_oauth_state`)?.value;
  const state = req.nextUrl.searchParams.get("state");
  const address = req.cookies.get(`${provider}_oauth_address`)?.value ?? "";
  const stateOk = Boolean(cookieState && state && cookieState.length === state.length &&
    crypto.timingSafeEqual(Buffer.from(cookieState), Buffer.from(state)));
  return { returnTo, address, stateOk };
}

export function clearStartCookies(res: NextResponse, provider: OAuthProvider) {
  for (const name of ["state", "return_to", "address"]) res.cookies.delete(`${provider}_oauth_${name}`);
}

/** Redirects back with an error code (safe to show in the URL). */
export function failRedirect(req: NextRequest, provider: OAuthProvider, returnTo: string, reason: string): NextResponse {
  const res = NextResponse.redirect(new URL(withParam(returnTo, `${provider}_error`, reason), req.url));
  clearStartCookies(res, provider);
  return res;
}

/**
 * Redirects back with `?oauth=<provider>` and the result in a cookie only
 * /api/auth/result receives; the page fetches it from there (useOAuthResult).
 */
export function successRedirect(
  req: NextRequest,
  provider: OAuthProvider,
  returnTo: string,
  result: Record<string, string | null>,
): NextResponse {
  const res = NextResponse.redirect(new URL(withParam(returnTo, "oauth", provider), req.url));
  clearStartCookies(res, provider);
  const value = base64url(Buffer.from(JSON.stringify({ provider, ...result })));
  res.cookies.set(RESULT_COOKIE, value, { ...COOKIE_OPTS, path: RESULT_PATH });
  return res;
}
