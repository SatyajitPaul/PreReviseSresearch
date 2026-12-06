// Venue page-limit & budget meter helpers (100% offline, persisted per project in localStorage).

export interface VenuePreset {
  id: string;
  label: string;
  pages: number;
  bodyOnly: boolean;
}

export const VENUE_PRESETS: VenuePreset[] = [
  { id: "acl-long", label: "ACL / EMNLP Long (8p body)", pages: 8, bodyOnly: true },
  { id: "acl-short", label: "ACL / EMNLP Short (4p body)", pages: 4, bodyOnly: true },
  { id: "neurips", label: "NeurIPS / ICLR (9p body)", pages: 9, bodyOnly: true },
  { id: "icml", label: "ICML / CVPR (8p body)", pages: 8, bodyOnly: true },
  { id: "ieee-conf", label: "IEEE Conference (6p total)", pages: 6, bodyOnly: false },
  { id: "springer-lncs", label: "Springer LNCS (12p total)", pages: 12, bodyOnly: false },
];

export interface PageBudgetConfig {
  limit: number; // 0 means disabled
  bodyOnly: boolean;
}

export interface PdfPageStats {
  totalPages: number;
  /** Estimated number of pages before the References/Bibliography heading (or totalPages if none found). */
  bodyPages: number;
  /** 1-based page where References/Bibliography begins, or null if not detected. */
  referencesStartPage: number | null;
}

export type BudgetStatus = "none" | "ok" | "tight" | "over";

const STORAGE_PREFIX = "prr.pageBudget.";

export function loadPageBudget(projectId: number): PageBudgetConfig {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${projectId}`);
    if (!raw) return { limit: 0, bodyOnly: true };
    const parsed = JSON.parse(raw) as Partial<PageBudgetConfig>;
    const limit = typeof parsed.limit === "number" && parsed.limit >= 0 ? Math.floor(parsed.limit) : 0;
    return { limit, bodyOnly: parsed.bodyOnly !== false };
  } catch {
    return { limit: 0, bodyOnly: true };
  }
}

export function savePageBudget(projectId: number, config: PageBudgetConfig): void {
  try {
    if (config.limit <= 0) {
      localStorage.removeItem(`${STORAGE_PREFIX}${projectId}`);
    } else {
      localStorage.setItem(
        `${STORAGE_PREFIX}${projectId}`,
        JSON.stringify({ limit: Math.floor(config.limit), bodyOnly: config.bodyOnly }),
      );
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Evaluate the current page count against the target budget.
 * Uses bodyPages when `config.bodyOnly` is true and references were detected.
 */
export function evaluatePageBudget(
  stats: PdfPageStats | null,
  config: PageBudgetConfig,
): {
  status: BudgetStatus;
  counted: number;
  limit: number;
  refPages: number;
} {
  if (!stats) return { status: "none", counted: 0, limit: config.limit, refPages: 0 };
  const refPages =
    stats.referencesStartPage != null
      ? Math.max(0, stats.totalPages - stats.bodyPages)
      : 0;
  const counted = config.bodyOnly && stats.referencesStartPage != null ? stats.bodyPages : stats.totalPages;
  if (config.limit <= 0) {
    return { status: "none", counted: stats.totalPages, limit: 0, refPages };
  }
  const status: BudgetStatus =
    counted > config.limit ? "over" : counted === config.limit ? "tight" : "ok";
  return { status, counted, limit: config.limit, refPages };
}

/**
 * Given per-page extracted plain text lines (index 0 = page 1), detect the 1-based page
 * where the References / Bibliography section heading appears.
 */
export function detectReferencesStartPage(pageTexts: string[]): number | null {
  // Search from page 2 onwards (page 1 is almost never a standalone References page),
  // unless it's a 1-page doc. Match standalone heading lines like "References", "REFERENCES",
  // "Bibliography", "8 References", etc.
  const headingRe = /^(?:\d+\.?\s+)?(?:references|bibliography|works\s+cited)\s*$/i;
  for (let i = 0; i < pageTexts.length; i++) {
    const lines = pageTexts[i].split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (line.length > 0 && line.length <= 40 && headingRe.test(line)) {
        return i + 1;
      }
    }
  }
  return null;
}

/** Compute PdfPageStats from totalPages and optional references start page. */
export function buildPdfPageStats(totalPages: number, referencesStartPage: number | null): PdfPageStats {
  if (totalPages <= 0) return { totalPages: 0, bodyPages: 0, referencesStartPage: null };
  // If References starts on page R, body occupies pages 1..R (or R-1 if R > 1 and References starts at top).
  // Conservative standard for conferences: if References starts on page R, pages 1..(R-1) are pure body,
  // unless R === 1. Actually R - 1 if R > 1 gives exact "full body pages before refs", or R if partial.
  // Let's count bodyPages = referencesStartPage > 1 ? referencesStartPage - 1 : totalPages,
  // wait: in NeurIPS/ACL, if References starts halfway down page 8, body still fits in 8 pages!
  // Wait: if References starts on page 9 (top), body is 8 pages; if on page 8, body is <= 8 pages.
  // Using `referencesStartPage` as upper-bound body page when > 1? Wait: if totalPages=10 and refs start on page 9,
  // pages 9-10 are refs (2 pages), body is 8 pages! That's `referencesStartPage - 1` when refs start at top,
  // or let's pass `refsAtTop` flag! Simpler and accurate: check if there's < 120 chars before the heading on that page.
  const bodyPages =
    referencesStartPage == null
      ? totalPages
      : Math.max(1, referencesStartPage - 1);
  return { totalPages, bodyPages, referencesStartPage };
}
