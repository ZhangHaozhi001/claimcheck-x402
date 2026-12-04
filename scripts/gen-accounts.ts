/**
 * Generate the two Hedera testnet ECDSA key pairs this project needs:
 *   - payer  (the demo client agent that pays per verification call)
 *   - payTo  (the ClaimCheck x402 service account that receives payments)
 *
 * Private keys are written ONLY to the isolated secrets file outside the
 * repo (../../secrets/accounts.json, mode 0600). Only public info
 * (EVM addresses / aliases) is printed.
 *
 * After generation, fund each EVM address with the Hedera testnet faucet
 * (100 HBAR, auto-creates a "hollow" account), then run
 * `npm run complete-accounts` to finalise the hollow accounts.
 */
import { PrivateKey } from "@x402/hedera";
import { writeFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const secretsPath = resolve(here, "../../secrets/accounts.json");

if (existsSync(secretsPath)) {
  console.error(`Secrets file already exists at ${secretsPath} — refusing to overwrite.`);
  process.exit(1);
}

function gen(label: string) {
  const key = PrivateKey.generateECDSA();
  return {
    label,
    privateKey: key.toStringRaw(),
    publicKey: key.publicKey.toStringRaw(),
    evmAddress: `0x${key.publicKey.toEvmAddress()}`,
  };
}

const payer = gen("payer");
const payTo = gen("payTo");
writeFileSync(secretsPath, JSON.stringify({ network: "testnet", payer, payTo }, null, 2), { mode: 0o600 });

console.log("Key pairs generated and stored in the isolated secrets file (0600).");
console.log(`  payer  EVM address (alias): ${payer.evmAddress}`);
console.log(`  payTo  EVM address (alias): ${payTo.evmAddress}`);
console.log("");
console.log("Next steps:");
console.log("  1. Fund BOTH addresses with the Hedera testnet faucet (100 HBAR each,");
console.log("     auto-creates the accounts): https://portal.hedera.com/faucet");
console.log("  2. Run `npm run complete-accounts` to finalise the hollow accounts");
console.log("     and resolve their 0.0.x account IDs.");
