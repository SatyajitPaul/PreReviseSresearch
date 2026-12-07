import { describe, expect, it } from "vitest";
import type { GitHubCommitEntry, Snapshot } from "@/lib/types";
import { formatShortRelative, initialsFor, mergeHistory } from "./historyTypes";

const sampleLocal: Snapshot[] = [
  {
    id: "loc-1111111",
    shortId: "loc1111",
    message: "Before submitting to NeurIPS\n\nChecked appendix tables and references.",
    at: "2026-12-06T10:00:00Z",
  },
  {
    id: "loc-2222222",
    shortId: "loc2222",
    message: "Manual snapshot",
    at: "2026-12-06T14:30:00Z",
  },
];

const sampleGitHub: GitHubCommitEntry[] = [
  {
    sha: "aaaaaaa1111111",
    shortSha: "aaaaaaa",
    message: "Tighten abstract & theorem 2 proof\r\n\r\nAddressed reviewer 1 clarity note.\r\nUpdated notation in Section 3.",
    authorName: "Ada Lovelace",
    authorLogin: "adalovelace",
    authorAvatarUrl: "https://avatars.githubusercontent.com/u/1?v=4",
    at: "2026-12-06T12:15:00Z",
    htmlUrl: "https://github.com/lab/paper/commit/aaaaaaa1111111",
  },
  {
    sha: "bbbbbbb2222222",
    shortSha: "bbbbbbb",
    message: "Add ablation results figure",
    authorName: "",
    authorLogin: "g-hopper",
    authorAvatarUrl: "https://avatars.githubusercontent.com/u/2?v=4",
    at: "2026-12-05T09:00:00Z",
    htmlUrl: "https://github.com/lab/paper/commit/bbbbbbb2222222",
  },
];

describe("mergeHistory", () => {
  it("merges local and GitHub entries sorted newest-first when filter is 'all'", () => {
    const merged = mergeHistory(sampleLocal, sampleGitHub, "all");
    expect(merged.map((item) => item.id)).toEqual([
      "loc-2222222",
      "aaaaaaa1111111",
      "loc-1111111",
      "bbbbbbb2222222",
    ]);
    expect(merged.map((item) => item.key)).toEqual([
      "local:loc-2222222",
      "github:aaaaaaa1111111",
      "local:loc-1111111",
      "github:bbbbbbb2222222",
    ]);
  });

  it("filters to only GitHub commits when filter is 'github'", () => {
    const merged = mergeHistory(sampleLocal, sampleGitHub, "github");
    expect(merged).toHaveLength(2);
    expect(merged.every((item) => item.source === "github")).toBe(true);
    expect(merged.map((item) => item.shortId)).toEqual(["aaaaaaa", "bbbbbbb"]);
  });

  it("filters to only local snapshots when filter is 'local'", () => {
    const merged = mergeHistory(sampleLocal, sampleGitHub, "local");
    expect(merged).toHaveLength(2);
    expect(merged.every((item) => item.source === "local")).toBe(true);
    expect(merged.map((item) => item.shortId)).toEqual(["loc2222", "loc1111"]);
  });

  it("splits multi-line commit and snapshot messages into title and trimmed note", () => {
    const merged = mergeHistory(sampleLocal, sampleGitHub, "all");

    const gh = merged.find((item) => item.id === "aaaaaaa1111111")!;
    expect(gh.title).toBe("Tighten abstract & theorem 2 proof");
    expect(gh.note).toBe("Addressed reviewer 1 clarity note.\nUpdated notation in Section 3.");

    const loc = merged.find((item) => item.id === "loc-1111111")!;
    expect(loc.title).toBe("Before submitting to NeurIPS");
    expect(loc.note).toBe("Checked appendix tables and references.");

    const singleLine = merged.find((item) => item.id === "loc-2222222")!;
    expect(singleLine.title).toBe("Manual snapshot");
    expect(singleLine.note).toBe("");
  });

  it("defaults local author to 'This computer' and falls back cleanly for GitHub authors", () => {
    const merged = mergeHistory(sampleLocal, sampleGitHub, "all");

    const loc = merged.find((item) => item.source === "local")!;
    expect(loc.authorName).toBe("This computer");
    expect(loc.authorLogin).toBe("");
    expect(loc.authorAvatarUrl).toBe("");
    expect(loc.htmlUrl).toBeNull();

    const ghNamed = merged.find((item) => item.id === "aaaaaaa1111111")!;
    expect(ghNamed.authorName).toBe("Ada Lovelace");
    expect(ghNamed.authorLogin).toBe("adalovelace");
    expect(ghNamed.htmlUrl).toBe("https://github.com/lab/paper/commit/aaaaaaa1111111");

    const ghFallback = merged.find((item) => item.id === "bbbbbbb2222222")!;
    expect(ghFallback.authorName).toBe("g-hopper");
    expect(ghFallback.authorLogin).toBe("g-hopper");
  });

  it("handles blank messages, identical timestamps, and invalid dates gracefully", () => {
    const local: Snapshot[] = [
      { id: "same-ts", shortId: "same1", message: "   ", at: "2026-12-06T12:00:00Z" },
      { id: "bad-ts", shortId: "bad1", message: "Old unparsed", at: "not-a-date" },
    ];
    const github: GitHubCommitEntry[] = [
      {
        sha: "same-ts-gh",
        shortSha: "",
        message: "Synced draft",
        authorName: "",
        authorLogin: "",
        authorAvatarUrl: "",
        at: "2026-12-06T12:00:00Z",
        htmlUrl: "",
      },
    ];

    const merged = mergeHistory(local, github, "all");
    expect(merged.map((i) => i.key)).toEqual([
      "github:same-ts-gh",
      "local:same-ts",
      "local:bad-ts",
    ]);
    expect(merged[0].shortId).toBe("same-ts");
    expect(merged[0].authorName).toBe("Co-author");
    expect(merged[0].htmlUrl).toBeNull();
    expect(merged[1].title).toBe("Saved version");
  });
});

describe("initialsFor", () => {
  it("extracts 2 uppercase initials from multi-word names", () => {
    expect(initialsFor("Ada Lovelace")).toBe("AL");
    expect(initialsFor("Marie Skłodowska Curie")).toBe("MC");
    expect(initialsFor("This computer")).toBe("TC");
  });

  it("extracts initials from hyphenated, underscored, or dotted handles", () => {
    expect(initialsFor("grace-hopper")).toBe("GH");
    expect(initialsFor("alan_turing")).toBe("AT");
    expect(initialsFor("@emmy.noether")).toBe("EN");
  });

  it("extracts a single uppercase initial for single-word names", () => {
    expect(initialsFor("alice")).toBe("A");
    expect(initialsFor("@satyajit")).toBe("S");
  });

  it("returns '?' for empty or punctuation-only strings", () => {
    expect(initialsFor("")).toBe("?");
    expect(initialsFor("   ")).toBe("?");
    expect(initialsFor("@---")).toBe("?");
  });
});

describe("formatShortRelative", () => {
  const now = new Date(2026, 11, 6, 15, 0, 0); // Dec 6, 2026 15:00 local

  const offset = (msAgo: number) => new Date(now.getTime() - msAgo).toISOString();

  it("formats moments within a minute as 'Just now'", () => {
    expect(formatShortRelative(offset(0), now)).toBe("Just now");
    expect(formatShortRelative(offset(45_000), now)).toBe("Just now");
    expect(formatShortRelative(offset(-15_000), now)).toBe("Just now");
  });

  it("formats minutes and hours ago", () => {
    expect(formatShortRelative(offset(60_000), now)).toBe("1m ago");
    expect(formatShortRelative(offset(12 * 60_000), now)).toBe("12m ago");
    expect(formatShortRelative(offset(59 * 60_000), now)).toBe("59m ago");
    expect(formatShortRelative(offset(3 * 3_600_000), now)).toBe("3h ago");
    expect(formatShortRelative(offset(23 * 3_600_000), now)).toBe("23h ago");
  });

  it("formats 24–48 hours ago as 'Yesterday'", () => {
    expect(formatShortRelative(offset(24 * 3_600_000), now)).toBe("Yesterday");
    expect(formatShortRelative(offset(36 * 3_600_000), now)).toBe("Yesterday");
  });

  it("formats older dates in the same year as 'Mon D' and prior years with the year", () => {
    const dec4 = new Date(2026, 11, 4, 10, 0, 0).toISOString();
    expect(formatShortRelative(dec4, now)).toBe("Dec 4");

    const priorYear = new Date(2025, 11, 4, 10, 0, 0).toISOString();
    expect(formatShortRelative(priorYear, now)).toBe("Dec 4, 2025");
  });

  it("returns the raw input when given an invalid timestamp", () => {
    expect(formatShortRelative("not-a-timestamp", now)).toBe("not-a-timestamp");
  });
});
