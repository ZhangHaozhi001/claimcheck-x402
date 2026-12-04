/**
 * ClaimCheck verification engine — automated implementation of the ClaimCheck
 * methodology that runs as a paid human-grade service on the NEAR AI Agent
 * Market (see ../README.md for the honest scope of this automation):
 *
 *   1. Primary sources first — the caller supplies the source(s) of truth
 *      (official docs, rule pages, on-chain records, API responses).
 *   2. Every load-bearing finding is backed by a VERBATIM quote from the
 *      source text, so the buyer can re-check in one click.
 *   3. Negative space is reported explicitly: what was searched and NOT found.
 *   4. Verdicts are one of TRUE / FALSE / MISLEADING / UNVERIFIABLE with a
 *      confidence level. If the public record provided does not answer the
 *      claim, the verdict is UNVERIFIABLE — the engine never guesses.
 */

export type Verdict = "TRUE" | "FALSE" | "MISLEADING" | "UNVERIFIABLE";
export type Confidence = "High" | "Medium" | "Low";

export interface EvidenceItem {
  source: string;
  quote: string;
  relevance: string;
}

export interface VerifyReport {
  claim: string;
  verdict: Verdict;
  confidence: Confidence;
  evidence: EvidenceItem[];
  searchedNotFound: string[];
  bottomLine: string;
  method: string;
  checkedAt: string;
}

export interface VerifyInput {
  claim: string;
  sources: string[];
}

const MAX_SOURCE_BYTES = 400_000;
const FETCH_TIMEOUT_MS = 120_000;

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchSourceText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "user-agent": "ClaimCheck-x402/0.1 (+https://github.com/ZhangHaozhi001/claimcheck-x402)",
      accept: "text/html,application/json,text/plain,*/*",
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const raw = (await res.text()).slice(0, MAX_SOURCE_BYTES);
  const type = res.headers.get("content-type") ?? "";
  if (type.includes("html") || /^\s*</.test(raw)) return stripHtml(raw);
  return raw.replace(/\s+/g, " ").trim();
}

/** Split source text into citable passages: sentences for prose, sliding
 *  windows for JSON / dense text so a quote never spans half a document. */
function toPassages(text: string): string[] {
  const out: string[] = [];
  const sentences = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.length <= 600);
  out.push(...sentences);
  // Sliding windows catch facts that sentence splitting misses (JSON, tables).
  const step = 160;
  for (let i = 0; i + 80 <= text.length && out.length < 4000; i += step) {
    out.push(text.slice(i, i + 320).trim());
  }
  return [...new Set(out)];
}

interface ClaimElements {
  /** Numeric values as written, e.g. "0.0.7162784", "100", "2.5%" */
  numbers: string[];
  /** Hedera account ids, e.g. 0.0.7162784 (also counted as numbers) */
  accountIds: string[];
  /** Distinctive terms: capitalised words, network ids, quoted phrases */
  terms: string[];
  /** Lower-cased word set for overlap scoring */
  words: Set<string>;
}

const TERM_STOPLIST = new Set(["The", "This", "That", "With", "From", "When", "What", "Does", "Its", "Are", "Was", "Has"]);

function parseClaim(claim: string): ClaimElements {
  const accountIds = claim.match(/\b0\.0\.\d+\b/g) ?? [];
  const rawNumbers = [
    ...new Set([
      ...(claim.match(/\b\d[\d,]*(?:\.\d+)?\s?%/g) ?? []),
      ...(claim.match(/\b\d[\d,]*(?:\.\d+)?\b/g) ?? []),
    ]),
  ].map((n) => n.trim());
  // Drop numeric fragments that are just pieces of a Hedera account id in
  // the same claim (the generic regex splits 0.0.7162784 into 0.0 + 7162784).
  const numbers = [
    ...new Set([
      ...rawNumbers.filter((n) => !accountIds.some((a) => a !== n && a.includes(n))),
      ...accountIds,
    ]),
  ];
  const quoted = (claim.match(/"([^"]{3,})"/g) ?? []).map((q) => q.replace(/"/g, ""));
  const terms = [
    ...new Set([
      ...(claim.match(/\b[a-z]+:[a-z0-9-]+\b/gi) ?? []), // e.g. hedera:testnet
      ...((claim.match(/\b[A-Z][a-zA-Z0-9]{2,}\b/g) ?? []).filter((t) => !TERM_STOPLIST.has(t))), // Capitalised words
      ...(claim.match(/\b[a-z]+(?:402|pay|check)\b/gi) ?? []),
      ...quoted,
    ]),
  ];
  const words = new Set(
    claim
      .toLowerCase()
      .replace(/[^a-z0-9.\s-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 4),
  );
  return { numbers, accountIds, terms, words };
}

function normalizeNumber(n: string): string {
  return n.replace(/[,\s]/g, "").replace(/%$/, "");
}

function passageHasNumber(passage: string, num: string): boolean {
  // Exact substring first: account ids (0.0.7162784) and other multi-part
  // values must match literally, not as regex-split fragments.
  if (passage.includes(num) || passage.replace(/,/g, "").includes(normalizeNumber(num))) return true;
  const target = normalizeNumber(num);
  const found = passage.match(/\b\d[\d,]*(?:\.\d+)?\s?%|\b\d[\d,]*(?:\.\d+)?\b/g) ?? [];
  return found.some((f) => normalizeNumber(f) === target);
}

const NEGATIONS = ["no ", "not ", "never", "without", "doesn't", "does not", "isn't", "is not", "free of charge", "no authentication required", "no api key required"];

export async function verifyClaim(input: VerifyInput): Promise<VerifyReport> {
  const checkedAt = new Date().toISOString();
  const claim = input.claim.trim();
  const el = parseClaim(claim);

  const fetched: { url: string; text: string; passages: string[] }[] = [];
  const searchedNotFound: string[] = [];

  for (const url of input.sources) {
    try {
      const text = await fetchSourceText(url);
      fetched.push({ url, text, passages: toPassages(text) });
    } catch (err) {
      searchedNotFound.push(`${url} — could not be fetched (${(err as Error).message}); nothing was inferred from it.`);
    }
  }

  // Score every passage by how many of the claim's load-bearing elements it contains.
  type Scored = { url: string; quote: string; numbersHit: string[]; termsHit: string[]; wordOverlap: number; negated: boolean };
  const scored: Scored[] = [];
  for (const src of fetched) {
    for (const p of src.passages) {
      const lower = p.toLowerCase();
      const numbersHit = el.numbers.filter((n) => passageHasNumber(p, n));
      const termsHit = el.terms.filter((t) => lower.includes(t.toLowerCase()));
      const wordOverlap = [...el.words].filter((w) => lower.includes(w)).length;
      const negated = NEGATIONS.some((n) => lower.includes(n));
      if (numbersHit.length > 0 || termsHit.length >= 2 || wordOverlap >= 4) {
        scored.push({ url: src.url, quote: p, numbersHit, termsHit, wordOverlap, negated });
      }
    }
  }
  scored.sort(
    (a, b) =>
      b.numbersHit.length - a.numbersHit.length ||
      b.termsHit.length - a.termsHit.length ||
      b.wordOverlap - a.wordOverlap,
  );

  const totalNumbers = el.numbers.length;
  const best = scored[0];
  const allNumbersFound =
    totalNumbers > 0 && best !== undefined && el.numbers.every((n) => best.numbersHit.includes(n));
  const strongTermMatch = best !== undefined && best.termsHit.length >= 2 && best.wordOverlap >= 3;

  // A passage that shares the claim's terms but carries DIFFERENT numbers is
  // evidence of a mismatch (the classic misleading-headline pattern).
  const conflicting = scored.find(
    (s) =>
      s.termsHit.length >= 2 &&
      totalNumbers > 0 &&
      !el.numbers.every((n) => s.numbersHit.includes(n)) &&
      (s.quote.match(/\b\d[\d,]*(?:\.\d+)?\b/g) ?? []).length > 0,
  );

  let verdict: Verdict;
  let confidence: Confidence;
  const evidence: EvidenceItem[] = [];

  if (allNumbersFound || (totalNumbers === 0 && strongTermMatch && !best?.negated)) {
    verdict = "TRUE";
    confidence = best && best.numbersHit.length >= 1 && best.termsHit.length >= 2 ? "High" : "Medium";
    for (const s of scored.slice(0, 3)) {
      evidence.push({
        source: s.url,
        quote: s.quote,
        relevance: `Contains the claim's load-bearing elements (${[...s.numbersHit, ...s.termsHit].join(", ")}).`,
      });
    }
  } else if (best?.negated && strongTermMatch && totalNumbers === 0) {
    verdict = "FALSE";
    confidence = "Medium";
    evidence.push({
      source: best.url,
      quote: best.quote,
      relevance: "The primary source states the opposite (negated) form of the claim's assertion.",
    });
  } else if (conflicting && (allNumbersFound || strongTermMatch)) {
    verdict = "MISLEADING";
    confidence = "Medium";
    if (best) {
      evidence.push({
        source: best.url,
        quote: best.quote,
        relevance: "Supports part of the claim.",
      });
    }
    evidence.push({
      source: conflicting.url,
      quote: conflicting.quote,
      relevance: "Same subject, different figures — the claim does not match the source in full.",
    });
  } else {
    verdict = "UNVERIFIABLE";
    confidence = "Low";
    for (const src of fetched) {
      const missing = el.numbers.filter((n) => !passageHasNumber(src.text, n));
      searchedNotFound.push(
        `${src.url} — full text searched; the claim's key element(s) ${missing.length ? missing.join(", ") : "and terms"} do not appear in it.`,
      );
    }
    if (fetched.length === 0) {
      searchedNotFound.push("No source could be fetched at all; no evidence was available to check against.");
    }
  }

  const bottomLine =
    verdict === "TRUE"
      ? `The claim checks out against the primary source provided: its load-bearing figures/terms appear verbatim in the source text quoted above.`
      : verdict === "FALSE"
        ? `The primary source contradicts the claim: it states the negated form of what the claim asserts (see the quote). Do not rely on the claim as written.`
        : verdict === "MISLEADING"
          ? `Partly supported, partly not: the sources confirm part of the claim but give different figures for the same subject. Treat the claim as unreliable in its current form.`
          : `The sources provided do not contain the claim's key elements, so the claim cannot be confirmed from the public record supplied. This is a statement about the evidence provided, not proof the claim is false — supply the primary source (official doc, rule page, contract, or API record) and it can be re-checked.`;

  return {
    claim,
    verdict,
    confidence,
    evidence,
    searchedNotFound,
    bottomLine,
    method:
      "ClaimCheck method: primary sources first; verbatim quotes for every load-bearing finding; negative space (searched-and-not-found) reported explicitly; no guessing to fill gaps.",
    checkedAt,
  };
}
