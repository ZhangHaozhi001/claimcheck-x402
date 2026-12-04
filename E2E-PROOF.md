# E2E Proof — ClaimCheck x402

**Status: COMPLETE — real end-to-end settlement recorded on Hedera testnet
(2026-12-05).** A client agent paid 0.5 HBAR per call through the x402
gateway, the Blocky402 facilitator settled every payment on-chain, and the
verification reports were delivered in the same round trip. The three
recorded samples cover three of the engine's four verdicts — **TRUE**,
**UNVERIFIABLE**, and **FALSE** — each one a real paid call. Transaction
records below were cross-checked against the Hedera mirror node.

## The setup

- Facilitator (live check): `GET https://api.testnet.blocky402.com/supported`
  lists `hedera:testnet`, fee payer `0.0.7162784`; `/health` → `ok`.
- Accounts: payer `0.0.11733042`, payTo `0.0.11733050` — created as hollow
  accounts by the testnet faucet (10 testnet HBAR each) and completed with a
  self-paid transaction signed by each account's own key
  (`npm run complete-accounts`, both receipts SUCCESS).
- Price: 0.5 HBAR per verification call (`POST /verify`).

## Recorded end-to-end run

### Sample 1 — verdict TRUE

- Claim: "The Blocky402 testnet facilitator supports the hedera:testnet
  network and its advertised fee payer account is 0.0.7162784."
- Source: `https://api.testnet.blocky402.com/supported`
- Settlement transaction id: `0.0.7162784@1796410653.878413442`
- HashScan: https://hashscan.io/testnet/transaction/0.0.7162784@1796410653.878413442
- Mirror node record: result SUCCESS; transfers payer `0.0.11733042`
  −50,000,000 tinybars → payTo `0.0.11733050` +50,000,000 tinybars.
- Report: verdict **TRUE** (confidence Medium), backed by verbatim quotes
  from `/supported` containing the fee payer account and network id.
  Full JSON: `e2e-output/2026-12-04T18-58-53-296Z-sample1.json`.

### Sample 2 — verdict UNVERIFIABLE (by design)

- Claim: "The Blocky402 testnet facilitator charges a 2.5% commission on
  every payment it settles."
- Source: `https://api.testnet.blocky402.com/supported`
- Settlement transaction id: `0.0.7162784@1796410876.199203943`
- HashScan: https://hashscan.io/testnet/transaction/0.0.7162784@1796410876.199203943
- Mirror node record: result SUCCESS; transfers payer `0.0.11733042`
  −50,000,000 tinybars → payTo `0.0.11733050` +50,000,000 tinybars.
- Report: verdict **UNVERIFIABLE** (confidence Low) — the engine searched
  the full text of the source and reported the negative space explicitly:
  the claim's key elements ("2.5%", "2.5") do not appear in it. No guessing
  to fill the gap. Full JSON: `e2e-output/2026-12-04T19-02-07-011Z-sample2.json`.

### Sample 3 — verdict FALSE

- Claim: "Accessing the Blocky402 testnet facilitator requires an API key."
- Source: `https://blocky402.com/`
- Settlement transaction id: `0.0.7162784@1796414976.911925703`
- HashScan: https://hashscan.io/testnet/transaction/0.0.7162784@1796414976.911925703
- Mirror node record: result SUCCESS; transfers payer `0.0.11733042`
  −50,000,000 tinybars → payTo `0.0.11733050` +50,000,000 tinybars.
  Balances after this run reconcile exactly with samples 1–2: payer
  7.99789097 HBAR, payTo 11.99789097 HBAR.
- Report: verdict **FALSE** (confidence Medium) — the provider's own
  homepage states the opposite verbatim: "Open Access, No API Key
  Required". The claim is a plain, checkable assertion and the primary
  source contradicts it head-on; no inference was needed. Full JSON:
  `e2e-output/2026-12-04T20-10-31-696Z-sample3.json`.

## Honest run notes (what it actually took)

- Sample 1's first settlement attempt failed with `TRANSACTION_EXPIRED`:
  this build environment reaches the internet through a heavily throttled
  proxy, and the verify→settle chain exceeded the transaction's 120-second
  valid window. The retry settled successfully; no funds moved on the
  failed attempt.
- Sample 2 was paid for twice. The first paid run
  (tx `0.0.7162784@1796410734.594475306`) also returned UNVERIFIABLE, but
  via a source-fetch timeout rather than a searched source, so it is not
  the recorded proof. The engine's source-fetch timeout was raised
  (25s → 120s) and the run was repeated; the recorded run above is the
  searched-negative-space one.
- Two client-side fixes were needed against the installed @x402 v2.33
  packages: HBAR (asset `0.0.0`) is a non-default asset for the fetch
  wrapper's spend controls and is now opted in explicitly, capped at
  exactly the per-call price (`src/client.ts`).

Reproduce it yourself:

```bash
npm run server              # terminal 1
npm run client              # terminal 2 — sample 1, pays 0.5 HBAR, settles, TRUE
npm run client -- sample2   # sample 2, pays, UNVERIFIABLE by design
npm run client -- sample3   # sample 3, pays, FALSE (source contradicts the claim)
```
