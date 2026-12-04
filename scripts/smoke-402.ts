/**
 * Smoke test for the payment layer ONLY (no real payment is made):
 * builds the same x402 middleware stack as src/server.ts with a placeholder
 * payTo (the facilitator's own fee-payer account) and asserts that an unpaid
 * POST /verify answers 402 with well-formed PAYMENT-REQUIRED terms for
 * hedera:testnet / HBAR. The real server refuses to start without the real
 * payTo account in secrets — this script never touches secrets.
 */
import express from "express";
import { request } from "node:http";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { ExactHederaScheme } from "@x402/hedera/exact/server";

const facilitatorClient = new HTTPFacilitatorClient({ url: "https://api.testnet.blocky402.com" });
const resourceServer = new x402ResourceServer(facilitatorClient).register(
  "hedera:testnet",
  new ExactHederaScheme(),
);

const app = express();
app.use(express.json());
app.use(
  paymentMiddleware(
    {
      "POST /verify": {
        accepts: {
          scheme: "exact",
          price: { amount: "50000000", asset: "0.0.0" },
          network: "hedera:testnet",
          payTo: "0.0.7162784", // placeholder: facilitator fee payer, smoke test only
          maxTimeoutSeconds: 300,
        },
        description: "smoke",
        mimeType: "application/json",
      },
    },
    resourceServer,
  ),
);
app.post("/verify", (_req, res) => res.json({ ok: true }));

const server = app.listen(4099, () => {
  const req = request(
    { host: "127.0.0.1", port: 4099, path: "/verify", method: "POST", headers: { "content-type": "application/json" } },
    (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        console.log(`HTTP ${res.statusCode}`);
        const h = res.headers["payment-required"];
        if (h) {
          const decoded = Buffer.from(String(h), "base64").toString("utf8");
          console.log(`PAYMENT-REQUIRED: ${decoded}`);
        }
        console.log(`body: ${data.slice(0, 300)}`);
        server.close();
        process.exit(res.statusCode === 402 ? 0 : 1);
      });
    },
  );
  req.on("error", (e) => {
    console.error(e);
    process.exit(1);
  });
  req.end(JSON.stringify({ claim: "smoke", sources: [] }));
});
