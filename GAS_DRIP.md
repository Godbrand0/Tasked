# Gas sponsorship (onboarding drip)

Mezo's gas token is **BTC**. A brand-new wallet can't call `registerUser` — or
apply for a bounty, or submit work — until it holds some BTC, which is a wall for
exactly the people Taskify wants: contributors who are here to *earn* MUSD and
haven't touched Mezo before.

This feature covers that first cliff, **invisibly**. When someone registers with
a fresh, empty wallet, Taskify sends it a small one-time BTC top-up from a
dedicated sponsor wallet before the `registerUser` transaction — enough for the
first ~5 transactions. The user never sees a "gas" step; registration just
works. After that they fund gas themselves (swap a bit of their first payout, or
bring BTC from elsewhere).

Scope, deliberately narrow:

- **Only** first-time contributor onboarding: `registerUser`, then the first few
  things they do (`applyForTask` / `joinCommunityTask` / `submitTask` / `setXVerified`).
- **One drip per Google identity, ever. One drip per wallet address, ever.**
- **Verified identities only: Google or a Privy-verified email.** A Google login (or Google linked on
  `/register`) mints the grant from its Google `subject`. An email login, or an email linked on
  `/register` with Privy `linkEmail`, mints it from the normalized address (`email:<address>`,
  stored in `gas_drips.google_sub`), so one inbox is one drip. Emails are cheaper to farm than
  Google accounts, so email drips are also limited per network: `GAS_DRIP_EMAIL_PER_IP_DAILY`
  (default 3 per hashed IP per 24h; needs `GAS_DRIP_SECRET`). Google was the only route until
  December 2026; requiring it was stranding email and wallet sign-ups at the last registration step.
- **Any empty wallet qualifies**, not only brand-new ones: it must hold no BTC and not be registered
  on Taskify. Requiring no history and no MEZO turned away real people whose wallet had been used
  before; the per-identity and per-address dedupe still allow one drip each.
- Creators and patrons pay their own gas — those actions move real money and are
  economically self-limiting.
- Not "gasless forever" — no relayer, no paymaster, no contract change.

## Farm resistance

Not cryptographic — economic. Every drip needs a fresh Google `sub`, proven by a
short-lived token the OAuth callback mints. Throwaway Google accounts cost a
farmer more (~$0.10–0.50 each) than the drip is worth (~a cent or two of BTC at
~5 L2 transactions), so farming is net-negative. `GAS_DRIP_DAILY_CAP` bounds the
worst case regardless. There is **no wallet-control signature** — it never
stopped farming (a farmer owns all their fake wallets) and only added a visible
prompt; the fresh-wallet checks + per-`sub` dedupe do the real work.

## How it works

There are two ways to prove the Google identity; both end at the same `/api/gas-drip` call
with the same kind of token, so the drip endpoint doesn't care which was used:

- **Privy login with Google** — `/api/identity/me` verifies the Privy session server-side, reads the
  linked Google account's `subject` (Google's stable per-user id, the same value the standalone OAuth
  path calls `sub`) and mints the grant from it. One Google account is therefore one drip however it
  signed in. `/register` skips the separate Google step for these users.
- **Wallet login (MetaMask/Rabby/…) + the Google step on `/register`** — the flow below, unchanged.

```
/register
  ├── user signs in with Google (free — web OAuth)
  │     callback mints a short-lived HMAC token proving the Google `sub`
  │     and passes it back in the redirect (only when GAS_DRIP_SECRET is set)
  ├── user connects their (empty) wallet, picks a role
  └── clicks "Register on Mezo →"
        client (handleRegister): balance is 0 and a gasGrant is in hand
                -> POST /api/gas-drip { address, gasGrant }   (silent, no prompt)
        server: verify the Google token  -> sub
                no gas_drips row for this sub or this address
                daily cap not hit
                wallet has no BTC and users(addr).role == 0
                reserve a gas_drips row (unique constraints = the race guard)
                sponsor wallet has enough BTC left (else 503 + log)
                send GAS_DRIP_AMOUNT_WEI BTC -> address, wait for receipt
                write tx_hash onto the reserved row
        client: poll balance until it lands, then call registerUser
        -> one wallet prompt (the register tx), paid from the top-up
```

Only visible on failure (cap hit / sponsor dry): one line pointing to the FAQ's
"how to get BTC on Mezo", instead of a doomed transaction.

Files: `frontend/app/api/gas-drip/route.ts`, `frontend/lib/gas-grant.ts`,
`frontend/app/api/auth/google/callback/route.ts` (mints the token for the Google step),
`frontend/app/api/identity/me/route.ts` (mints it for Privy Google logins),
`frontend/app/register/page.tsx` (`ensureGas` inside `handleRegister`),
`frontend/lib/wallet-context.tsx` (`nativeBalance` / `refetchNativeBalance`),
`supabase/migrations/0017_gas_drips.sql`.

## Setup

### 1. Sponsor wallet

Create a **new, dedicated** wallet — not the treasury, not the deployer. It only
ever sends small BTC transfers. Fund it with BTC on Mezo (start with ~0.001 BTC
and watch the burn rate). Keep the balance small; top it up on a schedule. A
leaked key can drain at most what's in it.

### 2. Database

Run `supabase/migrations/0017_gas_drips.sql` in the Supabase SQL editor.

### 3. Environment variables (Vercel + `frontend/.env.local`)

| Var | What | Example |
|---|---|---|
| `GAS_DRIP_PRIVATE_KEY` | sponsor wallet private key (`0x…`) | — |
| `GAS_DRIP_SECRET` | random string; signs the Google-identity token and hashes IPs | `openssl rand -hex 32` |
| `GAS_DRIP_AMOUNT_WEI` | drip size, in wei (BTC has 18 decimals) — ~5 transactions' worth, see calibration | `1282051282051` (~0.0000013 BTC, $0.10 at $78k/BTC) |
| `GAS_DRIP_DAILY_CAP` | max drips per rolling 24h. **`0` disables the whole feature.** | `10` (pilot — see below) |
| `GAS_DRIP_EMAIL_PER_IP_DAILY` | max email-verified drips per network (hashed IP) per rolling 24h. `0` turns the limit off. | `3` |
| `GAS_DRIP_MIN_SIGNER_BALANCE_WEI` | keep this much in the sponsor wallet as a reserve; below `amount + this`, the endpoint 503s | `0` |
| `GAS_DRIP_RPC_URL` | optional, server-only Mezo RPC for the drip. Use an API-keyed endpoint here: the keyless public RPC sheds load and fails more often from a serverless host. Falls back to `NEXT_PUBLIC_MEZO_RPC_URL`. | `https://…/your-key` |

The feature is **completely dormant** until `GAS_DRIP_PRIVATE_KEY`,
`GAS_DRIP_AMOUNT_WEI` (> 0), and `GAS_DRIP_DAILY_CAP` (> 0) are all set (and
Supabase + `NEXT_PUBLIC_TASKIFY_CONTRACT` are configured, which they already are).
Without them: the callback skips the token, `/register` shows a plain "you'll
need BTC" note with a link, and `/api/gas-drip` returns 503.

### 3b. Privy logins (optional)

The Privy path additionally needs `NEXT_PUBLIC_PRIVY_APP_ID` and `PRIVY_APP_SECRET` (server-only) so
`/api/identity/me` can verify sessions. Without them Privy users still register but get no grant, and
see the "you'll need BTC" note — wallet logins using the Google step are unaffected.

### 4. Calibrate `GAS_DRIP_AMOUNT_WEI`

Target: **~5 transactions' worth of BTC gas** — enough for `registerUser` plus a
first `applyForTask` / `joinCommunityTask` / `submitTask` / `setXVerified`, which
gets a contributor to their first payout (after which they have MUSD to swap for
more gas).

On Mezo mainnet, measure the gas used by those calls, take the current gas price,
multiply out for 5 txs, add ~30% headroom. It should still be small — Mezo is an
L2. Keep it **well under the cost of a throwaway Google account** so farming
stays unprofitable. Re-check if Mezo gas prices move.

**$0.10 pilot setting:** at ~$78k/BTC that's `1282051282051` wei
(~0.0000013 BTC). Recompute if BTC has moved meaningfully since — the amount
is fixed in wei, not pegged to a live price.

### Daily cap, sized to a $5 seed

A $5 sponsor float at $0.10/drip covers **~50 users** before it needs a
top-up. Start conservative so a single bad day (bug, or someone probing the
endpoint) can't drain the whole float before you notice:

- **`GAS_DRIP_DAILY_CAP = 10`** to start. Worst case if that's hit every day:
  10 × $0.10 = **$1/day (~$30/month)** — an acceptable ceiling for a pilot.
- Watch actual usage for a week (see Monitor below); raise the cap once you've
  seen real organic demand and the float can support it.
- The float itself is the harder limit day-to-day: 10/day empties a $5 float
  in 5 days flat-out, so also watch the sponsor wallet balance, not just the cap.

## Reliability

The send is retried up to 3 times with backoff, because one flaky RPC call anywhere inside a send
(nonce, gas estimate, fees, broadcast) fails the whole thing. Before each retry the wallet's balance
is checked: if it is already funded, an earlier attempt landed and nothing is sent again, so a lost
response can never pay twice. The transaction hash is recorded before the receipt is awaited, and a
receipt that can't be confirmed in time is logged but is not a failure — the client polls the balance
itself. Failures log `[gas-drip] send attempt N failed:` with the error name, message and RPC host.

## Operating it

- **Kill switch:** set `GAS_DRIP_DAILY_CAP=0` and redeploy (or just change the env
  var in Vercel and redeploy). Instant, total.
- **Refill:** send BTC to the sponsor wallet from the treasury wallet. The
  endpoint 503s and logs `sponsor wallet float low` when it can't cover the next
  drip + reserve.
- **Monitor:** `select count(*), sum(amount::numeric) from gas_drips where created_at > now() - interval '24 hours';`
  and check the sponsor wallet balance on the explorer. Conversion:
  `gas_drips` joined against `users_onchain` once the indexer runs.
- **Abuse ceiling:** worst case is `GAS_DRIP_AMOUNT_WEI × GAS_DRIP_DAILY_CAP` per
  day, if someone farms Google accounts + fresh wallets. Size the amount and cap
  so that number is an acceptable daily marketing spend. Rows carry an
  `ip_hash` (HMAC of the client IP) for loose after-the-fact rate analysis.

## Testnet first

Point the frontend at Mezo testnet (`NEXT_PUBLIC_MEZO_CHAIN_ID=31611`, testnet
RPC, testnet Taskify proxy `0x3e72A1E45CD5c499f1fd48C8f102Bf6C28381F69`), fund a
test sponsor wallet from `faucet.test.mezo.org`, and walk the flow with a fresh
wallet + fresh Google account before enabling on mainnet.

## Phase 2 — if the scope changes

If sponsorship needs to cover **all** contributor actions ongoing (not just the
onboarding cliff), or drip abuse consistently pins the daily cap despite the
per-identity limit, the next step is **EIP-2771 meta-transactions**: a V2
`upgradeToAndCall` that routes the contributor-side functions through a trusted
forwarder so a Taskify relayer pays gas and the user never needs BTC. That
touches all 61 `msg.sender` sites in `Taskify.sol` and re-opens the audit's
custody guarantee (`TASKIFY_SECURITY_AUDIT.md:19-34`), so it should precede a
professional audit, not follow it. Not in scope now.
