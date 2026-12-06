import { describe, expect, it } from "vitest";
import { formatLatexQuote, formatNoteQuote, useQuoteBridge } from "./quoteBridge";

describe("quoteBridge", () => {
  it("formats a highlight quote with LaTeX quotes, escaping, and citation", () => {
    const snippet = formatLatexQuote(
      { citekey: "vaswani2017", title: "Attention Is All You Need" },
      {
        quote: "We achieve 28.4% BLEU & fast training.",
        comment: "Key baseline result",
        page: 5,
        kind: "highlight",
      },
    );
    expect(snippet).toBe(
      "``We achieve 28.4\\% BLEU \\& fast training.''~\\cite{vaswani2017} % Key baseline result",
    );
  });

  it("formats a note-only annotation cleanly", () => {
    const snippet = formatLatexQuote(
      { citekey: "he2016", title: "ResNet" },
      { quote: "", comment: "Skip connections prevent degradation", page: 2, kind: "note" },
    );
    expect(snippet).toBe("Skip connections prevent degradation~\\cite{he2016}");
  });

  it("formats Markdown quotes for Research Hub Quick Notes", () => {
    const md = formatNoteQuote(
      { citekey: "vaswani2017", title: "Attention" },
      { quote: "Self-attention layers", comment: "Compare with RNN", page: 3, kind: "highlight" },
    );
    expect(md).toContain('> "Self-attention layers" — \\cite{vaswani2017} (p. 3)');
    expect(md).toContain("  - Note: Compare with RNN");
  });

  it("queues and consumes pending inserts only for the matching project", () => {
    const store = useQuoteBridge.getState();
    store.queueInsert(42, "``Hello''~\\cite{a}", "a");
    expect(useQuoteBridge.getState().lastProjectId).toBe(42);
    expect(useQuoteBridge.getState().consumePending(99)).toBeNull();
    const consumed = useQuoteBridge.getState().consumePending(42);
    expect(consumed?.snippet).toBe("``Hello''~\\cite{a}");
    expect(useQuoteBridge.getState().consumePending(42)).toBeNull();
  });
});
