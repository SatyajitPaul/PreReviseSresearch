// Offline Library-Grounded Claim Citation Finder (keyword extraction + local BM25-style ranking).
import type { Item } from "@/lib/types";

const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "between", "both", "but", "by",
  "can", "could", "did", "do", "does", "done", "during", "each", "either", "for", "from",
  "further", "had", "has", "have", "having", "here", "how", "however", "if", "in", "into",
  "is", "it", "its", "may", "might", "more", "most", "must", "no", "not", "of", "on", "only",
  "or", "other", "our", "out", "over", "own", "same", "should", "show", "shown", "shows",
  "since", "so", "some", "such", "than", "that", "the", "their", "them", "then", "there",
  "these", "they", "this", "those", "through", "thus", "to", "under", "until", "up", "use",
  "used", "using", "very", "was", "we", "were", "what", "when", "where", "which", "while",
  "who", "will", "with", "within", "without", "would",
]);

/** Strip LaTeX syntax and extract the top salient keywords from a highlighted claim sentence. */
export function extractClaimKeywords(rawClaim: string, maxTerms = 8): string[] {
  const cleaned = rawClaim
    .replace(/(^|[^\\])%.*$/gm, "$1")
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, " ")
    .replace(/\\(?:cite[a-z]*|ref|eqref|label|includegraphics)\*?(\[[^\]]*\])*\{[^}]*\}/g, " ")
    .replace(/\\[a-zA-Z@]+\*?/g, " ")
    .replace(/[{}[\]().,;:!?'"`~@#$%^&*+=<>|/\\]/g, " ")
    .toLowerCase();

  const freq = new Map<string, number>();
  for (const tok of cleaned.split(/\s+/)) {
    const t = tok.replace(/^-+|-+$/g, "");
    if (t.length < 3 || /^\d+$/.test(t) || STOPWORDS.has(t)) continue;
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }

  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)
    .slice(0, maxTerms)
    .map(([term]) => term);
}

/** Build a safe FTS5 query string (OR-joined prefixes) from extracted claim keywords. */
export function buildFtsClaimQuery(keywords: string[]): string {
  return keywords
    .map((k) => k.replace(/[^a-z0-9]/gi, ""))
    .filter((k) => k.length >= 3)
    .slice(0, 6)
    .join(" ");
}

export interface ClaimCitationMatch {
  item: Item;
  score: number;
  matchedTerms: string[];
  alreadyCited: boolean;
}

/**
 * Score candidate Library items against a claim's keywords using weighted field matching
 * (title > tags > abstract > venue/authors) plus FTS5 hit boost.
 */
export function rankClaimMatches(
  claim: string,
  allItems: Item[],
  ftsHitIds: Set<number>,
  citedItemIds: Set<number>,
  limit = 10,
): ClaimCitationMatch[] {
  const terms = extractClaimKeywords(claim, 10);
  if (terms.length === 0) return [];

  const matches: ClaimCitationMatch[] = [];

  for (const item of allItems) {
    const titleL = (item.title ?? "").toLowerCase();
    const abstractL = (item.abstract ?? "").toLowerCase();
    const tagsL = (item.tags ?? []).join(" ").toLowerCase();
    const venueL = (item.venue ?? "").toLowerCase();
    const authorL = (item.authors ?? [])
      .map((a) => `${a.given} ${a.family}`)
      .join(" ")
      .toLowerCase();

    let score = ftsHitIds.has(item.id) ? 6 : 0;
    const matchedTerms: string[] = [];

    for (const term of terms) {
      let hit = false;
      if (titleL.includes(term)) {
        score += 10;
        hit = true;
      }
      if (tagsL.includes(term)) {
        score += 7;
        hit = true;
      }
      if (abstractL.includes(term)) {
        score += 4;
        hit = true;
      }
      if (venueL.includes(term) || authorL.includes(term)) {
        score += 3;
        hit = true;
      }
      if (hit) matchedTerms.push(term);
    }

    // Coverage bonus when multiple distinct keywords match the same paper.
    if (matchedTerms.length >= 2) {
      score += matchedTerms.length * 4;
    }

    if (score > 0 && (matchedTerms.length > 0 || ftsHitIds.has(item.id))) {
      matches.push({
        item,
        score,
        matchedTerms,
        alreadyCited: citedItemIds.has(item.id),
      });
    }
  }

  matches.sort((a, b) => b.score - a.score || (b.item.year ?? 0) - (a.item.year ?? 0));
  return matches.slice(0, limit);
}
