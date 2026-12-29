"use client";

import { useEffect, useState } from "react";

export type OAuthResult = Record<string, string | null>;

/**
 * After an OAuth callback redirects back with `?oauth=<provider>`, fetches the
 * result (profile fields, link proof, gas grant) from /api/auth/result, which
 * hands it over once. Kept out of the URL so the tokens never land in logs or
 * history. Returns null until a result for `provider` arrives.
 */
export function useOAuthResult(provider: "google" | "github" | "x"): OAuthResult | null {
  const [result, setResult] = useState<OAuthResult | null>(null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("oauth") !== provider) return;
    params.delete("oauth");
    const rest = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`);
    // No cancel-on-cleanup: the result can only be read once, so a Strict
    // Mode double-run must not drop it.
    fetch("/api/auth/result", { method: "POST" })
      .then(res => res.json())
      .then((data: { result?: (OAuthResult & { provider?: string }) | null }) => {
        if (data.result?.provider === provider) setResult(data.result);
      })
      .catch(() => {});
  }, [provider]);
  return result;
}

/** URL that starts an OAuth flow for `address`, returning to `returnTo`. */
export function oauthStartUrl(provider: "google" | "github" | "x", address: string, returnTo: string): string {
  return `/api/auth/${provider}?${new URLSearchParams({ address, return_to: returnTo })}`;
}
