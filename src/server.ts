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
import {
  loadSecrets,
  FACILITATOR_URL,
  NETWORK,
  PRICE_TINYBARS,
  HBAR_ASSET,
  PORT,
  EXPECTED_NETWORK,
  EXPECTED_PRICE_TINYBARS,
  EXPECTED_FACILITATOR_URL,
  EXPECTED_PAYTO_ACCOUNT_ID,
} from "./config.js";

const secrets = loadSecrets();
const payTo = secrets.payTo.accountId;
if (!payTo) {
  console.error("payTo account ID missing from secrets — run `npm run gen-accounts` then fund the faucet and `npm run complete-accounts` first.");
  process.exit(1);
}

// Deployment-pin check: refuse to start if the network, price, facilitator,
// or receiving account drift from the values pinned in config.ts. A payment
// service must never silently quote a different price or pay a different
// account because an env var was set or a secrets file was swapped.
const pinProblems: string[] = [];
if (NETWORK !== EXPECTED_NETWORK) pinProblems.push(`network is ${NETWORK}, pinned to ${EXPECTED_NETWORK}`);
if (PRICE_TINYBARS !== EXPECTED_PRICE_TINYBARS)
  pinProblems.push(`PRICE_TINYBARS is ${PRICE_TINYBARS}, pinned to ${EXPECTED_PRICE_TINYBARS}`);
if (FACILITATOR_URL !== EXPECTED_FACILITATOR_URL)
  pinProblems.push(`FACILITATOR_URL is ${FACILITATOR_URL}, pinned to ${EXPECTED_FACILITATOR_URL}`);
if (payTo !== EXPECTED_PAYTO_ACCOUNT_ID)
  pinProblems.push(`payTo account is ${payTo}, pinned to ${EXPECTED_PAYTO_ACCOUNT_ID}`);
if (pinProblems.length > 0) {
  console.error(`Refusing to start — deployment pin mismatch:\n  - ${pinProblems.join("\n  - ")}`);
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

const MAX_CLAIM_CHARS = 2000;
const MIN_CLAIM_CHARS = 8;
const MAX_SOURCES = 5;

function badRequest(res: express.Response, code: string, error: string) {
  return res.status(400).json({ error, code });
}

app.post("/verify", async (req, res) => {
  const body = (req.body ?? {}) as { claim?: unknown; sources?: unknown };

  // Strict input validation — every rejection is explicit and machine-readable.
  if (typeof body.claim !== "string" || body.claim.trim().length === 0) {
    return badRequest(res, "CLAIM_REQUIRED", "Body must include a `claim` string (one checkable claim).");
  }
  const claim = body.claim.trim();
  if (claim.length < MIN_CLAIM_CHARS) {
    return badRequest(res, "CLAIM_TOO_SHORT", `\`claim\` must be at least ${MIN_CLAIM_CHARS} characters — one checkable claim, not a fragment.`);
  }
  if (claim.length > MAX_CLAIM_CHARS) {
    return badRequest(res, "CLAIM_TOO_LONG", `\`claim\` must be at most ${MAX_CLAIM_CHARS} characters. Split multi-part claims into one call per claim.`);
  }
  if (!Array.isArray(body.sources) || body.sources.length === 0) {
    return badRequest(
      res,
      "SOURCES_REQUIRED",
      "Body must include `sources`: at least one primary-source URL to check the claim against. ClaimCheck checks claims against sources of truth, not vibes.",
    );
  }
  if (body.sources.length > MAX_SOURCES) {
    return badRequest(res, "TOO_MANY_SOURCES", `At most ${MAX_SOURCES} sources per call; got ${body.sources.length}.`);
  }
  const sources: string[] = [];
  for (const s of body.sources) {
    if (typeof s !== "string") {
      return badRequest(res, "INVALID_SOURCE", "Every entry in `sources` must be a URL string.");
    }
    let parsed: URL;
    try {
      parsed = new URL(s);
    } catch {
      return badRequest(res, "INVALID_SOURCE_URL", `\`sources\` entry is not a valid URL: ${s.slice(0, 120)}`);
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return badRequest(res, "INVALID_SOURCE_URL", `Source URLs must be http(s); got protocol ${parsed.protocol} in: ${s.slice(0, 120)}`);
    }
    sources.push(s);
  }

  try {
    const report = await verifyClaim({ claim, sources });
    return res.json(report);
  } catch (err) {
    // Source-level failures (fetch errors, timeouts) are reported inside the
    // report itself by the engine; reaching this catch means the engine
    // itself failed — say so plainly, with a stable error code.
    console.error("verification engine failed:", err);
    return res.status(502).json({
      error: `Verification engine failed: ${(err as Error).message}`,
      code: "ENGINE_FAILED",
    });
  }
});

// Structured errors for malformed bodies instead of Express's default HTML.
app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  const e = err as { type?: string; status?: number } & Error;
  if (e?.type === "entity.parse.failed" || (e instanceof SyntaxError && e?.status === 400)) {
    return res.status(400).json({ error: "Request body must be valid JSON.", code: "INVALID_JSON" });
  }
  if (e?.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large (limit 256kb).", code: "BODY_TOO_LARGE" });
  }
  return next(err);
});

app.listen(PORT, () => {
  console.log(`ClaimCheck x402 server on http://localhost:${PORT} — POST /verify gated at ${Number(PRICE_TINYBARS) / 100_000_000} HBAR on ${NETWORK}, payTo ${payTo}, facilitator ${FACILITATOR_URL}`);
});
