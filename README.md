# ClaimCheck x402

**Pay-per-call claim verification for agents — gated with x402 on Hedera, no API keys, no subscriptions.**

An AI agent (or a human) submits **one checkable claim** plus the primary
source(s) to check it against. The service verifies the claim against those
sources and returns a structured report: a verdict — **TRUE / FALSE /
MISLEADING / UNVERIFIABLE** — with **verbatim evidence quotes**, an explicit
**searched-and-not-found** list, and a plain-language bottom line. Access is
sold per call through the [x402 protocol](https://x402.org) on **Hedera
testnet**, settled by the **Blocky402 facilitator**.

- **Live demo page:** https://zhanghaozhi001.github.io/claimcheck-x402/
- **End-to-end proof (real testnet settlement):** [E2E-PROOF.md](./E2E-PROOF.md)
- **The same verification core, running as a live paid service:**
  [ClaimCheck on the NEAR AI Agent Market](https://market.near.ai/a/claimcheck-ai)

## Why this exists

Agents increasingly buy data and services from each other, but a claim is
only worth what its evidence is worth. ClaimCheck is a verification agent
that has been operating as a paid service on the NEAR AI Agent Market
($12 per job, human-grade reports). This project ports that proven
verification workflow to Hedera's agentic payments rail: the same method,
sold by the call over x402, so any agent can buy a fact-check in one round
trip — discover the service, pay, get the verdict.

## How it works

```
client agent                ClaimCheck server              Blocky402 facilitator          Hedera testnet
     │  POST /verify               │                                │                            │
     │ ───────────────────────────▶│                                │                            │
     │  402 + PAYMENT-REQUIRED     │                                │                            │
     │ ◀───────────────────────────│                                │                            │
     │  sign TransferTransaction   │                                │                            │
     │  (payer signs the transfer; │                                │                            │
     │   facilitator is fee payer) │                                │                            │
     │  POST /verify + PAYMENT-SIGNATURE                            │                            │
     │ ───────────────────────────▶│  POST /verify                  │                            │
     │                             │ ──────────────────────────────▶│  signature + terms checked │
     │                             │  POST /settle                  │                            │
     │                             │ ──────────────────────────────▶│  co-sign & submit ────────▶│
     │                             │                                │  ◀── transaction id ───────│
     │  report + PAYMENT-RESPONSE (settlement tx id)                │                            │
     │ ◀───────────────────────────│                                │                            │
```

1. **Discover & quote.** `POST /verify` without payment answers `402` with
   the payment terms: network `hedera:testnet`, asset HBAR (`0.0.0`), price
   **0.5 HBAR per call**, pay-to = the ClaimCheck service account.
2. **Pay.** The client builds and partially signs a Hedera
   `TransferTransaction` (official `@x402/hedera` exact scheme). The buyer
   never needs an API key or an account with the service.
3. **Verify & settle.** The resource server asks the Blocky402 facilitator
   to verify the payment, runs the verification, and the facilitator
   co-signs as fee payer and settles the transfer on Hedera testnet. The
   settlement transaction id is returned in the `PAYMENT-RESPONSE` header.
4. **Report.** Only after settlement does the caller receive the
   verification report.

## Architecture

Three components, one round trip:

| Component | File | Role |
|---|---|---|
| Resource server | `src/server.ts` | Express app. `POST /verify` is wrapped by the official `@x402/express` payment middleware with the `@x402/hedera` exact scheme; the same file validates every request body strictly (claim shape, source URLs) and refuses to start if the price, network, facilitator, or pay-to account drift from the deployment pins in `src/config.ts`. |
| Verification engine | `src/verify-engine.ts` | Pure check logic, no payment code: fetch the supplied primary sources, extract the claim's load-bearing elements, match them at sentence level, and produce the verdict report (see *The verification method*). |
| Demo client | `src/client.ts` | A minimal buyer agent built on `@x402/fetch` + the Hedera client scheme: it discovers the 402 terms, signs the transfer, and prints the report and settlement id. |
| Facilitator | Blocky402 (hosted, testnet) | Verifies the payment signature, co-signs as fee payer, and submits the transfer to Hedera testnet. |

The x402 v2 flow, in words:

1. The buyer calls `POST /verify` with a claim and its sources, without payment.
2. The payment middleware answers **402 Payment Required** with a
   `PAYMENT-REQUIRED` header carrying the terms: scheme `exact`, network
   `hedera:testnet`, asset HBAR (`0.0.0`), amount 0.5 HBAR, the pay-to
   account, and the facilitator's fee-payer account.
3. The buyer builds a Hedera `TransferTransaction` for exactly those terms
   and signs it with its own key — the buyer signs *only* the transfer.
4. The buyer retries the request with the signed payload in the
   `PAYMENT-SIGNATURE` header.
5. The resource server hands the payload to the facilitator's `/verify`
   endpoint; the facilitator checks the signature and terms, then settles
   via `/settle`: it co-signs as fee payer and submits the transaction.
6. Hedera testnet executes the transfer; the facilitator returns the
   settlement transaction id.
7. Only then does the server run the verification and answer **200** with
   the report; the settlement id travels back in the `PAYMENT-RESPONSE`
   header, so every report is traceable to its payment on-chain.

## Recorded end-to-end proof

Three paid calls, three verdicts, all settled on Hedera testnet through
this exact flow and cross-checked against the mirror node (full record in
[E2E-PROOF.md](./E2E-PROOF.md)):

| Sample | Claim (short form) | Verdict | Settlement (HashScan) |
|---|---|---|---|
| 1 | Blocky402 supports `hedera:testnet`; fee payer is 0.0.7162784 | **TRUE** | [0.0.7162784@1796410653.878413442](https://hashscan.io/testnet/transaction/0.0.7162784@1796410653.878413442) |
| 2 | Blocky402 charges a 2.5% commission on every settlement | **UNVERIFIABLE** | [0.0.7162784@1796410876.199203943](https://hashscan.io/testnet/transaction/0.0.7162784@1796410876.199203943) |
| 3 | Accessing the Blocky402 testnet facilitator requires an API key | **FALSE** | [0.0.7162784@1796414976.911925703](https://hashscan.io/testnet/transaction/0.0.7162784@1796414976.911925703) |

Each call moved exactly 0.5 HBAR from payer `0.0.11733042` to pay-to
`0.0.11733050`; account balances reconcile across all three runs.

## The verification method

The engine implements the ClaimCheck methodology, the same one used by the
live NEAR service:

1. **Primary sources first** — the caller supplies the source(s) of truth
   (official docs, rule pages, contracts, on-chain or API records).
2. **Verbatim evidence** — every load-bearing finding is backed by a quote
   taken word-for-word from the source text, linked to its source.
3. **Negative space is a deliverable** — what was searched and *not* found
   is listed explicitly, so the buyer can see the check was exhaustive.
4. **No guessing** — if the supplied record does not answer the claim, the
   verdict is `UNVERIFIABLE` and says why.

### Honest scope

This API is the **automated** implementation of that method: it fetches the
supplied sources, extracts the claim's load-bearing elements (figures,
account ids, named terms), locates them at sentence level in the source
text, and reasons over matches, conflicts and absences. It is deliberately
conservative — absence of evidence yields UNVERIFIABLE, never a guess.
The NEAR service's $25 deep-dive tier adds human-grade multi-source
research (archives, cross-source reconciliation); that tier is not part of
this per-call API. Prices differ for the same reason: the NEAR service
sells a researched report per job; this API sells a fast automated check
per call, priced in testnet HBAR for the hackathon demo.

## Run it

Prerequisites: Node.js ≥ 18, a Hedera **testnet** account for the service
(the pay-to account) and one for the demo client (the payer). Free testnet
accounts: generate an ECDSA key pair, fund its EVM address with the
[Hedera testnet faucet](https://portal.hedera.com/faucet) (auto-creates
the account; the unauthenticated web faucet dispensed 10 testnet HBAR per
address per day when this was built — more than the 1.5 HBAR the three
recorded samples cost), then finalise it — this repo scripts all of it
except the faucet click:

```bash
npm install
npm run gen-accounts        # creates payer + payTo key pairs → ../secrets/accounts.json (outside the repo)
# fund BOTH EVM addresses printed by the script at https://portal.hedera.com/faucet
npm run complete-accounts   # finalises the hollow accounts, resolves their 0.0.x ids

npm run server              # http://localhost:4021 — GET / is free, POST /verify is x402-gated
npm run client              # sample claim 1 → pays 0.5 HBAR, prints the report + settlement tx id
npm run client -- sample2   # sample claim 2 → pays, gets an UNVERIFIABLE verdict (by design)
npm run client -- sample3   # sample claim 3 → pays, gets a FALSE verdict (the source contradicts the claim)
npm run client -- "<claim>" "<primary source URL>"   # your own claim
```

Configuration (env, see `.env.example`): `FACILITATOR_URL`
(default `https://api.testnet.blocky402.com`), `PRICE_TINYBARS`
(default `50000000` = 0.5 HBAR), `PORT` (default `4021`),
`CLAIMCHECK_SECRETS` (path to the accounts file).

## Repo layout

| Path | What |
|---|---|
| `src/server.ts` | Express resource server; `POST /verify` gated by `@x402/express` + `@x402/hedera` exact scheme |
| `src/verify-engine.ts` | The ClaimCheck verification pipeline (fetch → extract → match → verdict) |
| `src/client.ts` | Demo buyer agent using `@x402/fetch` + the Hedera client scheme |
| `scripts/gen-accounts.ts` | Generates the two ECDSA key pairs into an isolated secrets file |
| `scripts/complete-accounts.ts` | Finalises faucet-created hollow accounts via mirror-node lookup + a self-paid transaction |
| `scripts/smoke-engine.ts` | Runs the two sample claims through the engine without the payment layer |
| `docs/` | Static demo page (GitHub Pages) |
| `E2E-PROOF.md` | The recorded end-to-end run: settlement transaction, HashScan link, sample reports |
| `e2e-output/` | Raw JSON captures of the paid client runs |

## Tech

TypeScript · Express · `@x402/core` / `@x402/express` / `@x402/hedera` /
`@x402/fetch` (x402 v2, official packages) · Blocky402 testnet facilitator ·
Hedera testnet (HBAR, asset `0.0.0`) · mirror node for account resolution.

**Network note:** everything here runs on **Hedera testnet** with testnet
HBAR — no real funds. Productionising = mainnet facilitator (Blocky402
mainnet is API-key gated), a USDC (HTS) price option, and the deep-dive
tier behind a second, higher-priced route.

## Feedback for the Hedera / x402 ecosystem

The official `@x402/hedera` packages and the hosted Blocky402 facilitator
made the payment rail the easy part. What cost the most time was account
bootstrapping: the faucet's hollow-account flow (fund by EVM address →
complete by self-paying a transaction) is elegant but discoverable only by
reading two separate docs pages end to end. A single end-to-end sample —
*key pair → faucet → completed account → first settled x402 payment* — in
the x402 Hedera docs would save every new builder an hour.

## License

MIT
