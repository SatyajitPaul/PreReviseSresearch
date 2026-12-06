import { describe, expect, it } from "vitest";
import { filterCommands, scoreCommand, type CommandEntry } from "./commandPaletteLogic";

const noop = () => {};

const SAMPLE: CommandEntry[] = [
  { id: "nav-lib", category: "Navigation", title: "Go to Library", subtitle: "Papers & PDFs", run: noop },
  {
    id: "proj-1",
    category: "Manuscripts",
    title: "Attention Is All You Need",
    subtitle: "NeurIPS 2017",
    keywords: "transformer latex",
    run: noop,
  },
  {
    id: "paper-1",
    category: "Papers",
    title: "Deep Residual Learning for Image Recognition",
    subtitle: "He et al. · 2016 · he2016deep",
    keywords: "resnet cvpr",
    run: noop,
  },
  {
    id: "act-zen",
    category: "Actions",
    title: "Enter Zen Writing Mode",
    subtitle: "Distraction-free canvas",
    keywords: "focus fullscreen",
    run: noop,
  },
];

describe("commandPaletteLogic", () => {
  it("returns all entries up to limit on empty query", () => {
    expect(filterCommands(SAMPLE, "")).toHaveLength(4);
    expect(filterCommands(SAMPLE, "   ", 2)).toHaveLength(2);
  });

  it("matches multi-word queries across title, subtitle, and keywords", () => {
    const res = filterCommands(SAMPLE, "resnet 2016");
    expect(res.map((e) => e.id)).toEqual(["paper-1"]);
  });

  it("ranks prefix/title matches ahead of keyword/subsequence matches", () => {
    const titleScore = scoreCommand(SAMPLE[1], "attention");
    const kwScore = scoreCommand(SAMPLE[1], "transformer");
    expect(titleScore).toBeGreaterThan(kwScore);
  });

  it("returns empty array when no entry matches", () => {
    expect(filterCommands(SAMPLE, "zzzz-nonexistent")).toEqual([]);
  });
});
