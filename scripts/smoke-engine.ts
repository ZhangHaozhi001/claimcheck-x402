import { verifyClaim } from "../src/verify-engine.js";

const samples = [
  {
    name: "sample1 (expect TRUE)",
    claim:
      "The Blocky402 testnet facilitator supports the hedera:testnet network and its advertised fee payer account is 0.0.7162784.",
    sources: ["https://api.testnet.blocky402.com/supported"],
  },
  {
    name: "sample2 (expect UNVERIFIABLE)",
    claim: "The Blocky402 testnet facilitator charges a 2.5% commission on every payment it settles.",
    sources: ["https://api.testnet.blocky402.com/supported"],
  },
];

for (const s of samples) {
  const report = await verifyClaim(s);
  console.log(`\n===== ${s.name} =====`);
  console.log(JSON.stringify(report, null, 2));
}
