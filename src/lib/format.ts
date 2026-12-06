import type { Author, Item } from "./types";

export function authorShort(authors: Author[]): string {
  if (authors.length === 0) return "—";
  const fam = (a: Author) => a.family || a.given;
  if (authors.length === 1) return fam(authors[0]);
  if (authors.length === 2) return `${fam(authors[0])} & ${fam(authors[1])}`;
  return `${fam(authors[0])} et al.`;
}

export function authorsToText(authors: Author[]): string {
  return authors.map((a) => (a.given ? `${a.family}, ${a.given}` : a.family)).join("; ");
}

/** "Vaswani, Ashish; Shazeer, Noam" or "Ashish Vaswani and Noam Shazeer" -> Author[] */
export function textToAuthors(text: string): Author[] {
  const parts = text.includes(";") ? text.split(";") : text.split(/\s+and\s+|\n/);
  return parts
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p.includes(",")) {
        const [family, ...rest] = p.split(",");
        return { family: family.trim(), given: rest.join(",").trim() };
      }
      const idx = p.lastIndexOf(" ");
      return idx < 0
        ? { family: p, given: "" }
        : { family: p.slice(idx + 1), given: p.slice(0, idx) };
    });
}

export function relativeDate(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function itemLink(item: Item): string | null {
  if (item.doi) return `https://doi.org/${item.doi}`;
  if (item.arxivId) return `https://arxiv.org/abs/${item.arxivId}`;
  return item.url || null;
}

/** "my_paper-v2.pdf" -> "my paper v2" */
export function fileStem(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  return base.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim();
}
