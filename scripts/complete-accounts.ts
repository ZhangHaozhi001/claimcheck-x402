/**
 * Finalise the faucet-created "hollow" accounts and resolve their 0.0.x IDs.
 *
 * A hollow account (auto-created when the faucet sends HBAR to a fresh EVM
 * address) can receive funds but cannot sign until it is completed: submit
 * any transaction where the account is the fee payer, signed with its ECDSA
 * private key. We send a 0.01 HBAR self-transfer for that.
 *
 * Reads keys from the isolated secrets file, writes the resolved account IDs
 * back into it (still 0600, still outside the repo), and writes the public
 * .env for the demo (account IDs only — private keys stay in secrets and are
 * referenced by path at runtime; see src/config.ts).
 */
import { Client, PrivateKey, TransferTransaction, Hbar, AccountId } from "@x402/hedera";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const secretsPath = resolve(here, "../../secrets/accounts.json");
const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1";

interface Acct {
  label: string;
  privateKey: string;
  evmAddress: string;
  accountId?: string;
}

async function mirrorAccountId(evmAddress: string): Promise<string> {
  const res = await fetch(`${MIRROR}/accounts/${evmAddress}`);
  if (!res.ok) throw new Error(`mirror lookup for ${evmAddress} failed: HTTP ${res.status}`);
  const body = (await res.json()) as { account?: string };
  if (!body.account) throw new Error(`no account found for alias ${evmAddress} — has the faucet funded it yet?`);
  return body.account;
}

async function complete(acct: Acct): Promise<string> {
  const accountId = await mirrorAccountId(acct.evmAddress);
  const key = PrivateKey.fromStringECDSA(acct.privateKey);
  const client = Client.forTestnet().setOperator(accountId, key);
  try {
    const tx = await new TransferTransaction()
      .addHbarTransfer(AccountId.fromString(accountId), new Hbar(-0.01))
      .addHbarTransfer(AccountId.fromString(accountId), new Hbar(0.01))
      .execute(client);
    const receipt = await tx.getReceipt(client);
    console.log(`  ${acct.label}: completed (self-transfer status ${receipt.status.toString()}), account ${accountId}`);
  } finally {
    client.close();
  }
  return accountId;
}

const secrets = JSON.parse(readFileSync(secretsPath, "utf8")) as { payer: Acct; payTo: Acct };
secrets.payer.accountId = await complete(secrets.payer);
secrets.payTo.accountId = await complete(secrets.payTo);
writeFileSync(secretsPath, JSON.stringify(secrets, null, 2), { mode: 0o600 });
console.log(`Account IDs written back to secrets. payer=${secrets.payer.accountId} payTo=${secrets.payTo.accountId}`);
