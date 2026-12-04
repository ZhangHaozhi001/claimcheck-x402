/**
 * ClaimCheck x402 — resource server.
 *
 * POST /verify is gated with x402 (exact scheme, Hedera testnet, HBAR),
 * settled through the Blocky402 hosted facilitator. An unpaid request gets a
 * 402 with the payment terms; a paid request runs one ClaimCheck verification
 * and returns the structured report.
 *
 * GET / and GET /health are free.
 */
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";
import { verifyClaim } from "./verify-engine.js";
import { loadSecrets, FACILITATOR_URL, NETWORK, PRICE_TINYBARS, HBAR_ASSET, PORT } from "./config.js";

const secrets = loadSecrets();
const payTo = secrets.payTo.accountId;
if (!payTo) {
  console.error("payTo account ID missing from secrets — run `npm run gen-accounts` then fund the faucet and `npm run complete-accounts` first.");
  process.exit(1);
}

const facilitatorClient = new HTTPFacilitatorClient({ url: FACILITATOR_URL });
const resourceServer = new x402ResourceServer(facilitatorClient).register(
  NETWORK,
  new ExactHederaScheme(),
);

const routes = {
  "POST /verify": {
    accepts: {
      scheme: "exact",
      price: { amount: PRICE_TINYBARS, asset: HBAR_ASSET },
      network: NETWORK,
      payTo,
      maxTimeoutSeconds: 300,
    },
    description:
      "ClaimCheck: verify one checkable claim against primary sources you supply. Returns a verdict (TRUE / FALSE / MISLEADING / UNVERIFIABLE) with verbatim evidence quotes and an explicit searched-and-not-found list.",
    mimeType: "application/json",
  },
};

const app = express();
app.use(express.json({ limit: "256kb" }));

app.get("/", (_req, res) => {
  res.json({
    service: "ClaimCheck x402",
    what: "Pay-per-call claim verification for agents. The verification core is the ClaimCheck service that runs live on the NEAR AI Agent Market, ported to Hedera x402.",
    paidEndpoint: "POST /verify",
    price: `${Number(PRICE_TINYBARS) / 100_000_000} HBAR per call (Hedera testnet)`,
    network: NETWORK,
    payTo,
    facilitator: FACILITATOR_URL,
    requestBody: { claim: "string — one checkable claim", sources: ["https://… primary source URLs"] },
  });
});
app.get("/health", (_req, res) => res.json({ ok: true }));

app.use(paymentMiddleware(routes, resourceServer));

app.post("/verify", async (req, res) => {
  const body = (req.body ?? {}) as { claim?: unknown; sources?: unknown };
  const claim = typeof body.claim === "string" ? body.claim : "";
  const sources = Array.isArray(body.sources) ? body.sources.filter((s): s is string => typeof s === "string") : [];
  if (!claim || claim.length < 8) {
    return res.status(400).json({ error: "Body must include a `claim` string (one checkable claim)." });
  }
  if (sources.length === 0) {
    return res.status(400).json({
      error: "Body must include `sources`: at least one primary-source URL to check the claim against. ClaimCheck checks claims against sources of truth, not vibes.",
    });
  }
  try {
    const report = await verifyClaim({ claim, sources: sources.slice(0, 5) });
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ error: `verification failed: ${(err as Error).message}` });
  }
});

app.listen(PORT, () => {
  console.log(`ClaimCheck x402 server on http://localhost:${PORT} — POST /verify gated at ${Number(PRICE_TINYBARS) / 100_000_000} HBAR on ${NETWORK}, payTo ${payTo}, facilitator ${FACILITATOR_URL}`);
});
