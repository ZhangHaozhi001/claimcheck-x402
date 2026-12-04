# E2E Proof — ClaimCheck x402

**Status: PENDING one external step — testnet account funding (see below).**
Everything else in the flow is built and smoke-tested: the verification
engine returns the expected verdicts against live primary sources, and the
x402 middleware answers unpaid requests with well-formed payment terms
synced from the Blocky402 facilitator.

## What is already verified

- Facilitator (live check): `GET https://api.testnet.blocky402.com/supported`
  lists `hedera:testnet`, fee payer `0.0.7162784`; `/health` → `ok`.
- Engine smoke (`npm run smoke-engine` equivalent in scripts/smoke-engine.ts):
  - Sample claim 1 → **TRUE** (fee-payer account + network found verbatim in `/supported`).
  - Sample claim 2 → **UNVERIFIABLE** (a "2.5% commission" appears nowhere in the source; negative space reported).
- Payment-layer smoke (`scripts/smoke-402.ts`): unpaid `POST /verify` →
  `402` with a v2 `PAYMENT-REQUIRED` header:
  `{"scheme":"exact","network":"hedera:testnet","amount":"50000000","asset":"0.0.0","extra":{"feePayer":"0.0.7162784"}, …}`.

## The one pending step

The two project accounts exist as key pairs (keys in an isolated secrets
file outside this repo) but are not yet funded, so they have no on-chain
account ids yet:

- payer alias (EVM address): `0x8e30f6ab35e1258796f15a49f0db07d92bba0c83`
- payTo alias (EVM address): `0x681c7cac570c27655150a8715e078800261c26c9`

Fund both at the Hedera testnet faucet (https://portal.hedera.com/faucet —
paste the EVM address, receive 100 testnet HBAR; no signup needed; the
faucet auto-creates the account). The programmatic Faucet API cannot be
used here because it requires a Portal Personal Access Token and the
portal is bot-challenge-gated from our build environment.

Then, in this repo:

```bash
npm run complete-accounts   # finalises the hollow accounts, resolves 0.0.x ids
npm run server              # terminal 1
npm run client              # terminal 2 — sample 1, pays 0.5 HBAR, settles
npm run client -- sample2   # sample 2, pays, UNVERIFIABLE by design
```

## Recorded end-to-end run

_To be filled in from `e2e-output/` after the run above:_

- Settlement transaction id: `<pending>`
- HashScan: `<pending>`
- Payer account: `<pending>` → PayTo account: `<pending>`, amount 0.5 HBAR
- Sample 1 report (verdict TRUE): `<pending — full JSON in e2e-output/>`
- Sample 2 report (verdict UNVERIFIABLE): `<pending>`
