"use client";

import { createContext, useContext, useEffect, useRef, useState, ReactNode } from "react";
import { useAccount, useBalance, useDisconnect, useReadContract } from "wagmi";
import { useCreateWallet, usePrivy, useWallets } from "@privy-io/react-auth";
import { useSetActiveWallet } from "@privy-io/wagmi";
import { formatUnits } from "viem";
import { CONTRACT_ADDRESSES, MUSD_DECIMALS } from "@/lib/constants";
import { ROLE_ID, roleToString } from "@/lib/taskify";
import { useTaskifyTx, useTaskifyUser } from "@/lib/use-taskify";
import { assertGoogleAvailable } from "@/lib/identity";
import type { UserRole } from "@/lib/mock";
import { authedFetch } from "@/lib/authed-fetch";

const ERC20_BALANCE_ABI = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

// Defaults to the real Mezo mainnet MUSD address; override via env for
// testnet or a custom devnet deployment.
const MUSD_ADDRESS = (process.env.NEXT_PUBLIC_MUSD_CONTRACT ?? CONTRACT_ADDRESSES.mainnet.musd) as `0x${string}`;
const MEZO_ADDRESS = (process.env.NEXT_PUBLIC_MEZO_CONTRACT ?? CONTRACT_ADDRESSES.mainnet.mezo) as
  | `0x${string}`
  | undefined;

export interface WalletState {
  connected: boolean;
  address: string;
  /** display_name if set, else the on-chain username. */
  username: string;
  /** Always the raw on-chain username, regardless of any display_name override. */
  onchainUsername: string;
  role: UserRole | null;
  isRegistered: boolean;
  musdBalance: number;
  mezoBalance: number;
  /** Native BTC balance in wei — Mezo's gas token. */
  nativeBalance: bigint;
  /** Exact on-chain token balances (18 decimals) — the number fields above are lossy, so use these for Max/validation. */
  musdRawBalance: bigint;
  mezoRawBalance: bigint;
  refetchTokenBalances: () => Promise<void>;
  /** Whether the connected wallet holds any BTC to pay gas with. */
  hasGas: boolean;
  githubVerified: boolean;
  githubHandle: string;
  githubAvatar: string;
  xVerified: boolean;
  xHandle: string;
  xAvatar: string;
  googleVerified: boolean;
  googleEmail: string;
  googleName: string;
  googleAvatar: string;
  customAvatar: string;
  /** customAvatar if uploaded, else googleAvatar, else githubAvatar, else xAvatar — for UI spots that only show one avatar. */
  avatarUrl: string;
  experienceLevel: number;
  tasksCompleted: number;
  totalEarned: number;
}

/** sessionStorage key for where to send the user after signing in (see signIn). */
export const AFTER_SIGN_IN_KEY = "taskify:after-sign-in";
/** Window event signIn() fires when the user is already signed in. */
export const SIGN_IN_EVENT = "taskify:sign-in";

interface WalletContextValue extends WalletState {
  connect: () => void;
  /**
   * Sign in or sign up: opens the login modal (or skips it when already signed
   * in) and, once we know whether the account is registered, sends the user to
   * /register or to `next` (default /dashboard). See PostSignInRedirect.
   */
  signIn: (next?: string) => void;
  /** True once the on-chain registration lookup for the connected wallet has returned. */
  registrationKnown: boolean;
  disconnect: () => void;
  /** Masked address of the wallet this login's Gmail/email is already tied to, when it isn't this one. Null when there's no conflict (or it hasn't been checked). */
  identityConflict: string | null;
  /**
   * Whether saves to our API will work for the connected wallet:
   *   ok          signed in, and this wallet belongs to the login
   *   signed_out  a wallet is connected but there's no Privy session (the
   *               extension reconnected on its own, or the session expired);
   *               every save fails with "Please sign in again"
   *   unlinked    signed in, but this wallet isn't one of the login's wallets;
   *               every save fails with "That wallet isn't linked to your login"
   *   unknown     still loading, or nothing connected
   */
  session: "ok" | "signed_out" | "unlinked" | "unknown";
  /** Sign in with the connected wallet, or link it to the current login. */
  signInWithWallet: () => Promise<void>;
  /** Switch the site to a wallet that already belongs to the login, if one is connected. Null when there isn't one. */
  switchToLinkedWallet: (() => Promise<void>) | null;
  register: (data: {
    username: string;
    role: UserRole;
    experienceLevel: number;
    googleEmail: string;
    googleName?: string;
    googleAvatar?: string;
    /** Signed proof of the Google/email identity, from the OAuth callback or /api/identity/me. */
    linkProof?: string;
  }) => Promise<void>;
  /** Re-read the native BTC balance (e.g. after a gas top-up) and return it in wei. */
  refetchNativeBalance: () => Promise<bigint>;
  /** Switch your primary role. An identity label only (it never restricts what you can do), rate-limited on-chain. */
  changeRole: (role: UserRole) => Promise<void>;
  linkX: (handle: string, avatar: string | undefined, linkProof: string) => Promise<void>;
  unlinkX: () => Promise<void>;
  /** Off-chain only — there's no on-chain setGithubVerified, unlike X's setXVerified. */
  linkGithub: (handle: string, avatar: string | undefined, linkProof: string) => Promise<void>;
  unlinkGithub: () => Promise<void>;
  /** Off-chain only — for legacy accounts registered before Google existed. */
  linkGoogle: (email: string, name: string | undefined, avatar: string | undefined, linkProof: string) => Promise<void>;
  /** Off-chain only — dataUrl from a client-side FileReader read, capped at ~1.5MB server-side. */
  uploadAvatar: (dataUrl: string) => Promise<void>;
  removeAvatar: () => Promise<void>;
  /** Off-chain only — there's no on-chain setUsername. */
  updateDisplayName: (name: string) => Promise<void>;
}

const WalletCtx = createContext<WalletContextValue | null>(null);

// ─── Provider ─────────────────────────────────────────────────────────────────

export function WalletProvider({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount();
  const { login, logout, ready, authenticated, user, getAccessToken } = usePrivy();
  const { createWallet } = useCreateWallet();
  const { wallets, ready: walletsReady } = useWallets();
  const { setActiveWallet } = useSetActiveWallet();
  const { disconnectAsync: wagmiDisconnect } = useDisconnect();
  const creatingWallet = useRef(false);
  const [identityConflict, setIdentityConflict] = useState<string | null>(null);
  const { send } = useTaskifyTx();

  // After a Privy login, ask the server whether this login's Gmail/email is
  // already linked to a different wallet (see /api/identity/check). Fails open
  // on errors: the unique index on profiles.google_email_normalized is the
  // hard guard for the off-chain record; this is the up-front block.
  useEffect(() => {
    if (!ready || !authenticated || !address) {
      setIdentityConflict(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const token = await getAccessToken();
        if (!token) return;
        const res = await fetch("/api/identity/check", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ address }),
        });
        if (!res.ok) return;
        const data: { conflict?: boolean; linkedAddress?: string } = await res.json();
        if (!cancelled) setIdentityConflict(data.conflict ? data.linkedAddress ?? "another wallet" : null);
      } catch (err) {
        console.error("[identity-check] failed:", err);
      }
    })();
    return () => { cancelled = true; };
  }, [ready, authenticated, address, getAccessToken]);

  const { user: onchainUser, refetch: refetchUser, loaded: registrationLoaded } = useTaskifyUser(address);
  // githubHandle/xHandle display info (avatar, verified flags) lives off-chain
  // in Supabase's profiles table — the contract only stores the username
  // string and a self-declared xVerified bool. Merged in below.
  const [githubHandle, setGithubHandle] = useState("");
  const [githubAvatar, setGithubAvatar] = useState("");
  const [xHandle, setXHandle] = useState("");
  const [xAvatar, setXAvatar] = useState("");
  const [googleEmail, setGoogleEmail] = useState("");
  const [googleName, setGoogleName] = useState("");
  const [googleAvatar, setGoogleAvatar] = useState("");
  const [customAvatar, setCustomAvatar] = useState("");
  const [displayName, setDisplayName] = useState("");

  useEffect(() => {
    if (!address) {
      setGithubHandle("");
      setGithubAvatar("");
      setXHandle("");
      setXAvatar("");
      setGoogleEmail("");
      setGoogleName("");
      setGoogleAvatar("");
      setCustomAvatar("");
      setDisplayName("");
      return;
    }
    authedFetch(`/api/profile?address=${address}`)
      .then((res) => res.json())
      .then((data: { profile?: { github_handle?: string; github_avatar_url?: string; x_handle?: string; x_avatar_url?: string; google_email?: string; google_name?: string; google_avatar_url?: string; custom_avatar_url?: string; display_name?: string } }) => {
        setGithubHandle(data.profile?.github_handle ?? "");
        setGithubAvatar(data.profile?.github_avatar_url ?? "");
        setXHandle(data.profile?.x_handle ?? "");
        setXAvatar(data.profile?.x_avatar_url ?? "");
        setGoogleEmail(data.profile?.google_email ?? "");
        setGoogleName(data.profile?.google_name ?? "");
        setGoogleAvatar(data.profile?.google_avatar_url ?? "");
        setCustomAvatar(data.profile?.custom_avatar_url ?? "");
        setDisplayName(data.profile?.display_name ?? "");
      })
      .catch(() => {});
  }, [address]);

  const { data: musdRaw, refetch: refetchMusd } = useReadContract({
    address: MUSD_ADDRESS,
    abi: ERC20_BALANCE_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && MUSD_ADDRESS) },
  });

  const { data: mezoRaw, refetch: refetchMezo } = useReadContract({
    address: MEZO_ADDRESS,
    abi: ERC20_BALANCE_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && MEZO_ADDRESS) },
  });

  const musdBalance = musdRaw !== undefined ? Number(formatUnits(musdRaw as bigint, MUSD_DECIMALS)) : 0;
  const mezoBalance = mezoRaw !== undefined ? Number(formatUnits(mezoRaw as bigint, MUSD_DECIMALS)) : 0;

  const { data: nativeBal, refetch: refetchNativeBal } = useBalance({
    address: address as `0x${string}` | undefined,
    query: { enabled: Boolean(address) },
  });
  const nativeBalance = nativeBal?.value ?? BigInt(0);
  const musdRawBalance = (musdRaw as bigint | undefined) ?? BigInt(0);
  const mezoRawBalance = (mezoRaw as bigint | undefined) ?? BigInt(0);
  async function refetchTokenBalances() {
    await Promise.all([refetchMusd(), refetchMezo(), refetchNativeBal()]);
  }
  const hasGas = nativeBalance > BigInt(0);
  async function refetchNativeBalance(): Promise<bigint> {
    const r = await refetchNativeBal();
    return r.data?.value ?? BigInt(0);
  }

  // Signed in to Privy (e.g. Google) but no wallet linked: createOnLogin can
  // leave a user in this state, and calling login() again just warns
  // ("already logged in"). Create the wallet explicitly, and log Privy's real
  // error if it fails — the login modal otherwise sits on "Creating your wallet".
  async function ensureWallet() {
    if (creatingWallet.current) return;
    creatingWallet.current = true;
    try {
      await createWallet({ createAdditional: false });
    } catch (err) {
      console.error("[privy] wallet creation failed:", err);
    } finally {
      creatingWallet.current = false;
    }
  }

  const hasLinkedWallet = Boolean(user?.linkedAccounts.some((a) => a.type === "wallet"));
  useEffect(() => {
    if (!ready || !authenticated || !user || hasLinkedWallet) return;
    const t = setTimeout(() => { void ensureWallet(); }, 4000); // give createOnLogin its chance first
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, authenticated, user?.id, hasLinkedWallet]);

  function handleSignIn(next?: string) {
    try { sessionStorage.setItem(AFTER_SIGN_IN_KEY, `${Date.now()}|${next || "/dashboard"}`); } catch { /* storage blocked: no redirect */ }
    if (!authenticated || !isConnected) handleConnect();
    else window.dispatchEvent(new Event(SIGN_IN_EVENT));
  }

  function handleConnect() {
    if (authenticated) {
      if (!hasLinkedWallet) void ensureWallet();
      return;
    }
    login();
  }

  // See WalletContextValue.session.
  const linkedAddresses = new Set(
    (user?.linkedAccounts ?? [])
      .filter((a) => a.type === "wallet" && "address" in a && typeof a.address === "string")
      .map((a) => (a as { address: string }).address.toLowerCase()),
  );
  const session: WalletContextValue["session"] =
    !ready || !isConnected || !address ? "unknown"
    : !authenticated ? "signed_out"
    : !user ? "unknown"
    : linkedAddresses.has(address.toLowerCase()) ? "ok"
    : "unlinked";

  const activeConnected = wallets.find((w) => w.address.toLowerCase() === address?.toLowerCase());
  const linkedConnected = walletsReady
    ? wallets.find((w) => linkedAddresses.has(w.address.toLowerCase()) && w.address.toLowerCase() !== address?.toLowerCase())
    : undefined;

  async function signInWithWallet() {
    // loginOrLink signs in with this wallet when there's no session, or links
    // it to the current login when there is one. Either way Privy asks the
    // wallet for a signature. Only an external wallet (MetaMask etc.) can do
    // that on its own: a Privy embedded wallet can't sign without a session.
    if (activeConnected && activeConnected.walletClientType !== "privy") {
      await activeConnected.loginOrLink();
      return;
    }
    // No usable wallet: typically wagmi remembered an embedded wallet from a
    // session that has since expired. Drop that stale connection first, or
    // the site keeps showing a connected wallet nobody can sign with, then
    // open the normal sign-in (Google / email / wallet).
    if (!authenticated && isConnected) await wagmiDisconnect().catch(() => {});
    login();
  }

  async function handleDisconnect() {
    // logout() ends the Privy session and disconnects the wagmi connector with
    // it. With no session (expired) logout() has nothing to end and leaves
    // wagmi's remembered connection behind, so disconnect wagmi directly too.
    await logout().catch(() => {});
    await wagmiDisconnect().catch(() => {});
  }

  // Best-effort sync to the off-chain profiles table (bio, linked-handle
  // display info — see supabase/schema.sql). Fire-and-forget: the on-chain
  // read stays the source of truth for role/registration regardless of
  // whether this succeeds, so a flaky network call never blocks anything.
  function syncProfile(addr: string, fields: Record<string, unknown>) {
    authedFetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: addr, ...fields }),
    }).catch(() => {});
  }

  // Awaited version of syncProfile for account linking: the server can reject
  // an expired link proof, and Settings needs to show that.
  async function saveProfile(addr: string, fields: Record<string, unknown>) {
    const res = await authedFetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address: addr, ...fields }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error ?? "Failed to save your profile");
    }
  }

  // Calls registerUser on-chain and waits for confirmation. Throws on
  // failure (rejected tx, wallet cancellation) so callers can surface the
  // error instead of optimistically assuming success.
  async function register(data: {
    username: string;
    role: UserRole;
    experienceLevel: number;
    googleEmail: string;
    googleName?: string;
    googleAvatar?: string;
    linkProof?: string;
  }) {
    if (!address) throw new Error("No wallet connected");
    // Also checked earlier by /register (before the gas top-up); repeated here
    // because registerUser is on-chain and can't be undone.
    await assertGoogleAvailable(data.googleEmail, address);
    // GitHub/X are no longer collected at registration — both on-chain
    // flags start false; linkGithub/linkX set them (or the off-chain
    // equivalent) afterward, from Settings.
    await send("registerUser", [data.username, ROLE_ID[data.role], data.experienceLevel, false, false]);
    setGoogleEmail(data.googleEmail);
    setGoogleName(data.googleName ?? "");
    setGoogleAvatar(data.googleAvatar ?? "");
    // Saved before the welcome email below, which is sent to this address.
    const registeredAddress = address;
    void saveProfile(registeredAddress, {
      google_email: data.googleEmail || null,
      google_name: data.googleName || null,
      google_avatar_url: data.googleAvatar || null,
      // Google already hands over a verified email — use it as the
      // notification email automatically instead of asking again at
      // registration. Editable/removable later from Settings.
      email: data.googleEmail || null,
      // The server only stores google_* from this signed proof.
      link_proof: data.linkProof || undefined,
    })
      .catch(() => {})
      // One-time welcome email (app/api/welcome-email). Best-effort: the
      // account is already registered whether or not it goes out.
      .then(() => authedFetch("/api/welcome-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: registeredAddress }),
      }))
      .catch(() => {});
    await refetchUser();
  }

  async function changeRole(newRole: UserRole) {
    if (!address || !onchainUser.role) return;
    await send("setRole", [ROLE_ID[newRole]]);
    await refetchUser();
  }

  // Off-chain only, same as linkGithub. The contract has setXVerified /
  // users[].xVerified, but nothing on-chain reads it (joinCommunityTask
  // doesn't check it), so a gas transaction + wallet popup just to attach a
  // social handle isn't worth it — and made linking fragile (it silently
  // no-op'd whenever the on-chain user row hadn't loaded yet). "X verified"
  // for display is derived from either source below, like GitHub.
  async function linkX(handle: string, avatar: string | undefined, linkProof: string) {
    if (!address) return;
    await saveProfile(address, { link_proof: linkProof });
    setXHandle(handle);
    setXAvatar(avatar ?? "");
  }

  async function unlinkX() {
    if (!address) return;
    setXHandle("");
    setXAvatar("");
    syncProfile(address, { x_handle: null, x_avatar_url: null });
  }

  // GitHub has no on-chain setGithubVerified (unlike X) — the on-chain flag
  // is only ever set at registration time, and stays whatever it was set to
  // then. A post-registration link is purely off-chain; "verified" status
  // for display purposes is derived below from either source.
  async function linkGithub(handle: string, avatar: string | undefined, linkProof: string) {
    if (!address) return;
    await saveProfile(address, { link_proof: linkProof });
    setGithubHandle(handle);
    setGithubAvatar(avatar ?? "");
  }

  async function unlinkGithub() {
    if (!address) return;
    setGithubHandle("");
    setGithubAvatar("");
    syncProfile(address, { github_handle: null, github_avatar_url: null });
  }

  // Off-chain only, same as linkGithub — for accounts registered before
  // Google became the required identity, linking it after the fact from
  // Settings rather than at registration time.
  async function linkGoogle(email: string, name: string | undefined, avatar: string | undefined, linkProof: string) {
    if (!address) return;
    await saveProfile(address, { link_proof: linkProof });
    setGoogleEmail(email);
    setGoogleName(name ?? "");
    setGoogleAvatar(avatar ?? "");
  }

  // Unlike the other link* functions this is awaited and can throw — the
  // server enforces a size cap on custom_avatar_url (see app/api/profile),
  // so the caller (Settings) needs a real error, not a silent no-op.
  async function uploadAvatar(dataUrl: string) {
    if (!address) return;
    const res = await authedFetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, custom_avatar_url: dataUrl }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "Failed to upload profile picture");
    setCustomAvatar(dataUrl);
  }

  async function removeAvatar() {
    if (!address) return;
    setCustomAvatar("");
    syncProfile(address, { custom_avatar_url: null });
  }

  // Off-chain only — Taskify.sol has no setUsername, the on-chain username
  // set at registration is permanent. This overrides it for display
  // purposes wherever the app reads it through this context.
  async function updateDisplayName(name: string) {
    if (!address) return;
    const trimmed = name.trim();
    const res = await authedFetch("/api/profile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ address, display_name: trimmed }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "Failed to update display name");
    setDisplayName(trimmed);
  }

  const value: WalletContextValue = {
    connected: isConnected,
    address: address ?? "",
    musdBalance,
    mezoBalance,
    nativeBalance,
    musdRawBalance,
    mezoRawBalance,
    refetchTokenBalances,
    hasGas,
    refetchNativeBalance,
    // Off-chain display_name overrides the permanent on-chain username for
    // display purposes — see updateDisplayName. onchainUsername always
    // exposes the real on-chain value underneath, for spots that need it
    // specifically (e.g. Settings shows both).
    username: displayName || onchainUser.username,
    onchainUsername: onchainUser.username,
    role: onchainUser.role ? roleToString(onchainUser.role) as UserRole : null,
    isRegistered: onchainUser.role !== 0,
    // GitHub can be linked entirely off-chain post-registration (no
    // setGithubVerified on-chain), so "verified" for display purposes has
    // to check both the on-chain flag (legacy/registration-time) and the
    // off-chain handle (linked later from Settings).
    githubVerified: onchainUser.githubVerified || Boolean(githubHandle),
    // xVerified follows the same either-source rule now that linkX is off-chain.
    githubHandle,
    githubAvatar,
    xVerified: onchainUser.xVerified || Boolean(xHandle),
    xHandle,
    xAvatar,
    googleVerified: Boolean(googleEmail),
    googleEmail,
    googleName,
    googleAvatar,
    customAvatar,
    avatarUrl: customAvatar || googleAvatar || githubAvatar || xAvatar,
    experienceLevel: onchainUser.experienceLevel,
    tasksCompleted: onchainUser.tasksCompleted,
    totalEarned: Number(formatUnits(onchainUser.totalEarned, MUSD_DECIMALS)),
    connect: handleConnect,
    signIn: handleSignIn,
    registrationKnown: Boolean(address) && registrationLoaded,
    disconnect: handleDisconnect,
    identityConflict,
    session,
    signInWithWallet,
    switchToLinkedWallet: linkedConnected ? () => setActiveWallet(linkedConnected) : null,
    register,
    changeRole,
    linkX,
    unlinkX,
    linkGithub,
    unlinkGithub,
    linkGoogle,
    uploadAvatar,
    removeAvatar,
    updateDisplayName,
  };

  return <WalletCtx.Provider value={value}>{children}</WalletCtx.Provider>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletCtx);
  if (!ctx) throw new Error("useWallet must be inside WalletProvider");
  return ctx;
}

export function formatAddress(addr: string) {
  if (!addr) return "";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export function formatBalance(amount: number) {
  return amount.toLocaleString(undefined, { maximumFractionDigits: 2 });
}
