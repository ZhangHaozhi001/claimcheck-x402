/**
 * ClaimCheck x402 — demo client agent.
 *
 * A minimal "agent buyer": it requests POST /verify, receives the 402 terms,
 * signs a Hedera transfer via the official x402 Hedera client scheme, lets
 * the Blocky402 facilitator settle it on testnet, and prints the verification
 * report plus the settlement transaction id (also saved under e2e-output/).
 *
 * Usage:
 *   npm run client              → sample claim 1 (expect TRUE)
 *   npm run client -- sample2   → sample claim 2 (expect UNVERIFIABLE)
 *   npm run client -- sample3   → sample claim 3 (expect FALSE)
 *   npm run client -- "<claim>" "<sourceUrl>" [more sources…]
 */
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { ExactHederaScheme } from "@x402/hedera/exact/client";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSecrets, SERVER_URL, NETWORK, HBAR_ASSET, PRICE_TINYBARS } from "./config.js";

const SAMPLES: Record<string, { claim: string; sources: string[] }> = {
  sample1: {
    claim:
      "The Blocky402 testnet facilitator supports the hedera:testnet network and its advertised fee payer account is 0.0.7162784.",
    sources: ["https://api.testnet.blocky402.com/supported"],
  },
  sample2: {
    claim: "The Blocky402 testnet facilitator charges a 2.5% commission on every payment it settles.",
    sources: ["https://api.testnet.blocky402.com/supported"],
  },
  sample3: {
    claim: "Accessing the Blocky402 testnet facilitator requires an API key.",
    sources: ["https://blocky402.com/"],
  },
};

const args = process.argv.slice(2);
const sample = SAMPLES[args[0]] ?? SAMPLES.sample1;
const claim = args.length >= 2 ? args[0] : sample.claim;
const sources = args.length >= 2 ? args.slice(1) : sample.sources;
const sampleName = args.length >= 2 ? "custom" : args[0] in SAMPLES ? args[0] : "sample1";

const secrets = loadSecrets();
if (!secrets.payer.accountId) {
  console.error("payer account ID missing — run gen-accounts + faucet + complete-accounts first.");
  process.exit(1);
}

const signer = createClientHederaSigner(
  secrets.payer.accountId,
  PrivateKey.fromStringECDSA(secrets.payer.privateKey),
  { network: "hedera:testnet" },
);
const client = new x402Client().register("hedera:*", new ExactHederaScheme(signer));
// HBAR (asset 0.0.0) is a non-default asset for @x402/fetch spend controls:
// opt it in explicitly, capped at exactly the per-call price.
client.setSpendControls({
  allowedAssets: [{ network: NETWORK, asset: HBAR_ASSET, maxAmountPerPayment: PRICE_TINYBARS }],
});
const fetchWithPay = wrapFetchWithPayment(fetch, client);

console.log(`→ POST ${SERVER_URL}/verify`);
console.log(`  claim: ${claim}`);
console.log(`  sources: ${sources.join(", ")}`);

const res = await fetchWithPay(`${SERVER_URL}/verify`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ claim, sources }),
});

const paymentResponse = res.headers.get("payment-response");
let settlement: unknown = null;
if (paymentResponse) {
  try {
    settlement = JSON.parse(Buffer.from(paymentResponse, "base64").toString("utf8"));
  } catch {
    settlement = paymentResponse;
  }
}
const bodyText = await res.text();
console.log(`← HTTP ${res.status}`);
if (settlement) console.log(`  settlement: ${JSON.stringify(settlement)}`);
console.log(bodyText);

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), "../e2e-output");
mkdirSync(outDir, { recursive: true });
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outPath = resolve(outDir, `${stamp}-${sampleName}.json`);
writeFileSync(
  outPath,
  JSON.stringify({ claim, sources, httpStatus: res.status, settlement, report: safeJson(bodyText) }, null, 2),
);
console.log(`  saved: ${outPath}`);

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
