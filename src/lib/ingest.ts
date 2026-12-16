import "server-only";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { extractText, getDocumentProxy } from "unpdf";
import { generateJson } from "./gemini";
import type { Bin, CityRules, Rule, RuleVerdict } from "./types";

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_CHARS = 300_000;

function isPrivateAddress(ip: string) {
  if (ip === "::1" || ip.startsWith("fc") || ip.startsWith("fd") || ip.startsWith("fe80")) return true;
  const v4 = ip.replace(/^::ffff:/, "");
  if (isIP(v4) !== 4) return false;
  const [a, b] = v4.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

async function assertPublicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("That doesn't look like a valid link.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Only http(s) links are supported.");
  const { address } = await lookup(url.hostname);
  if (isPrivateAddress(address)) throw new Error("That link points to a private address.");
  return url;
}

function decodeEntities(s: string) {
  const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', ndash: "-", mdash: "-", hellip: "..." };
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => named[n.toLowerCase()] ?? m);
}

function htmlToText(html: string) {
  return decodeEntities(
    html
      .replace(/<(script|style|noscript|svg|template|iframe)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, "\n")
      .replace(/<li[^>]*>/gi, "\n- ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

/** Fetches a city guide and returns its text, one entry per page for PDFs. */
export async function fetchGuide(rawUrl: string): Promise<{ pages: string[]; kind: "pdf" | "html"; url: string }> {
  const url = await assertPublicUrl(rawUrl);
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; Binspector/0.1; recycling-guide-reader)", Accept: "text/html,application/pdf;q=0.9,*/*;q=0.5" },
    redirect: "follow",
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`The guide couldn't be downloaded (HTTP ${res.status}).`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength > MAX_BYTES) throw new Error("The guide is larger than 15 MB.");

  const type = res.headers.get("content-type") ?? "";
  const isPdf = type.includes("pdf") || (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46);
  if (isPdf) {
    const pdf = await getDocumentProxy(buf);
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = text.map((t) => t.replace(/\s+/g, " ").trim());
    if (!pages.join("").trim()) throw new Error("This PDF has no extractable text (it may be a scanned image).");
    return { pages, kind: "pdf", url: res.url || url.toString() };
  }
  const text = htmlToText(new TextDecoder().decode(buf));
  if (text.length < 200) throw new Error("Couldn't find readable text on that page.");
  return { pages: [text], kind: "html", url: res.url || url.toString() };
}

/** Lowercase, ASCII letters/digits only, single spaces: robust to quote/dash/whitespace differences. */
const norm = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();

function locateQuote(quote: string, normPages: string[]): { verified: boolean; page?: number } {
  const q = norm(quote);
  if (q.length < 8) return { verified: false };
  const idx = normPages.findIndex((p) => p.includes(q));
  return idx === -1 ? { verified: false } : { verified: true, page: idx + 1 };
}

const SYSTEM = `You turn a city's official recycling guide into a precise rule set for checking what is in a resident's RECYCLING bin.

Extract rules that help decide whether an item belongs in the recycling bin(s), and how to prepare it. Cover, when the guide mentions them: paper, cardboard, pizza boxes / food-soiled paper, plastic bottles and containers (and which kinds), caps and lids, plastic bags and film, bagging recyclables, metal cans, foil, glass, cartons, coffee cups, takeout containers, styrofoam, rinsing/emptying rules, and items explicitly not accepted. Also list the bins/carts the guide names.

Strict rules:
- quote must be copied EXACTLY, word for word, from the guide text: one sentence or list entry, at most 30 words. Do not paraphrase, fix typos, or join separate passages. If you cannot quote it, leave the rule out.
- Only include rules the guide actually states. Never add general recycling knowledge.
- verdict: "accepted", "not_accepted", or "conditional" (accepted only if a condition is met; put the condition in "condition").
- bins: id is short kebab-case; name as the guide says it; color is a CSS color matching the bin.
- bin: the id of the bin it goes in, or "" if it does not go in any listed bin.
- Up to 60 rules. One item or item group per rule.`;

const SCHEMA = {
  type: "object",
  properties: {
    cityName: { type: "string" },
    authority: { type: "string" },
    bins: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          name: { type: "string" },
          color: { type: "string" },
        },
        required: ["id", "name", "color"],
      },
    },
    rules: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item: { type: "string" },
          verdict: { type: "string", enum: ["accepted", "not_accepted", "conditional"] },
          bin: { type: "string" },
          condition: { type: "string" },
          quote: { type: "string" },
        },
        required: ["item", "verdict", "bin", "quote"],
      },
    },
  },
  required: ["cityName", "authority", "bins", "rules"],
};

interface RawRules {
  cityName: string;
  authority: string;
  bins: Bin[];
  rules: { item: string; verdict: RuleVerdict; bin: string; condition?: string; quote: string }[];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "city";

export async function ingestGuide(rawUrl: string, nameHint?: string): Promise<{ city: CityRules; model: string; ms: number; dropped: number }> {
  const guide = await fetchGuide(rawUrl);

  let budget = MAX_CHARS;
  const docText = guide.pages
    .map((p, i) => {
      const chunk = p.slice(0, Math.max(0, budget));
      budget -= chunk.length;
      return guide.kind === "pdf" ? `--- Page ${i + 1} ---\n${chunk}` : chunk;
    })
    .filter((c) => c.trim())
    .join("\n\n");

  const result = await generateJson<RawRules>({
    system: SYSTEM,
    parts: [
      { text: `Source: ${guide.url}${nameHint ? `\nCity: ${nameHint}` : ""}\n\nGUIDE TEXT:\n${docText}` },
    ],
    schema: SCHEMA,
    // Long guides take a while to read.
    timeoutMs: 120_000,
    deadlineMs: 250_000,
  });

  const normPages = guide.pages.map(norm);
  const binIds = new Set(result.data.bins.map((b) => b.id));
  const all: Rule[] = result.data.rules.slice(0, 80).map((r, i) => {
    const loc = locateQuote(r.quote, normPages);
    return {
      id: `R${i + 1}`,
      item: r.item,
      verdict: r.verdict,
      bin: binIds.has(r.bin) ? r.bin : "",
      ...(r.condition ? { condition: r.condition } : {}),
      quote: r.quote.trim(),
      ...(guide.kind === "pdf" && loc.page ? { page: loc.page } : {}),
      verified: loc.verified,
    };
  });

  // Keep only rules whose quote really is in the guide: no invented rules.
  const rules = all.filter((r) => r.verified);
  const name = nameHint || result.data.cityName;

  return {
    city: {
      id: slug(name),
      name,
      authority: result.data.authority,
      sourceUrl: guide.url,
      sourceKind: guide.kind,
      fetchedAt: new Date().toISOString().slice(0, 10),
      bins: result.data.bins,
      rules,
    },
    model: result.model,
    ms: result.ms,
    dropped: all.length - rules.length,
  };
}
