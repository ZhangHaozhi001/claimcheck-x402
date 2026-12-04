import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export interface AccountSecrets {
  label: string;
  privateKey: string;
  publicKey: string;
  evmAddress: string;
  accountId?: string;
}

export interface Secrets {
  network: string;
  payer: AccountSecrets;
  payTo: AccountSecrets;
}

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const SECRETS_PATH =
  process.env.CLAIMCHECK_SECRETS ?? resolve(projectRoot, "../secrets/accounts.json");

export function loadSecrets(): Secrets {
  return JSON.parse(readFileSync(SECRETS_PATH, "utf8")) as Secrets;
}

/** Blocky402 hosted testnet facilitator (no API key). Fee payer 0.0.7162784. */
export const FACILITATOR_URL = process.env.FACILITATOR_URL ?? "https://api.testnet.blocky402.com";
export const NETWORK = "hedera:testnet" as const;
/** Price per verification call: 0.5 HBAR = 50,000,000 tinybars (testnet demo pricing). */
export const PRICE_TINYBARS = process.env.PRICE_TINYBARS ?? "50000000";
export const HBAR_ASSET = "0.0.0";
export const PORT = Number(process.env.PORT ?? 4021);
export const SERVER_URL = process.env.SERVER_URL ?? `http://localhost:${PORT}`;

/**
 * Deployment pins. The server refuses to start if the loaded secrets or the
 * environment drift from these values. They pin THIS deployment: the price
 * quoted to buyers, the network, the facilitator, and the account that
 * receives payment must never change silently because an env var was set or
 * a secrets file was swapped. To redeploy with different values, change the
 * pins here — in code, in review, on purpose.
 */
export const EXPECTED_NETWORK = "hedera:testnet";
export const EXPECTED_PRICE_TINYBARS = "50000000"; // 0.5 HBAR per call
export const EXPECTED_FACILITATOR_URL = "https://api.testnet.blocky402.com";
export const EXPECTED_PAYTO_ACCOUNT_ID = "0.0.11733050";
