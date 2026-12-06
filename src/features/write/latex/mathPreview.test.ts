import { describe, expect, it } from "vitest";
import {
  findMathAtOffset,
  latexMathHoverExtension,
  renderLatexMathHtml,
} from "./mathPreview";

describe("findMathAtOffset", () => {
  it("detects inline $...$ math and returns null outside it", () => {
    const doc = "Energy is $E = mc^2$ in relativity.";
    const inside = findMathAtOffset(doc, doc.indexOf("mc"));
    expect(inside).toEqual({
      from: 10,
      to: 20,
      tex: "E = mc^2",
      display: false,
    });

    // On opening '$' and closing '$'
    expect(findMathAtOffset(doc, 10)?.tex).toBe("E = mc^2");
    expect(findMathAtOffset(doc, 19)?.tex).toBe("E = mc^2");

    // Outside math
    expect(findMathAtOffset(doc, 0)).toBeNull();
    expect(findMathAtOffset(doc, 20)).toBeNull();
  });

  it("detects display $$...$$ math", () => {
    const doc = "Before\n$$\\int_0^1 x^2 dx = \\frac{1}{3}$$\nAfter";
    const match = findMathAtOffset(doc, doc.indexOf("\\int") + 2);
    expect(match).not.toBeNull();
    expect(match?.display).toBe(true);
    expect(match?.tex).toBe("\\int_0^1 x^2 dx = \\frac{1}{3}");
  });

  it("detects \\[...\\] and \\(...\\) delimiters", () => {
    const doc = "Inline \\(\\alpha + \\beta\\) and display \\[\\sum_{i=1}^n i\\].";
    const inline = findMathAtOffset(doc, doc.indexOf("\\alpha"));
    expect(inline?.display).toBe(false);
    expect(inline?.tex).toBe("\\alpha + \\beta");

    const display = findMathAtOffset(doc, doc.indexOf("\\sum"));
    expect(display?.display).toBe(true);
    expect(display?.tex).toBe("\\sum_{i=1}^n i");
  });

  it("detects equation, equation*, align, and align* environments", () => {
    const doc = [
      "\\begin{equation}",
      "  a^2 + b^2 = c^2 \\label{eq:pyth}",
      "\\end{equation}",
      "",
      "\\begin{align*}",
      "  f(x) &= x^2 \\\\",
      "  g(x) &= \\sqrt{x}",
      "\\end{align*}",
    ].join("\n");

    const eq = findMathAtOffset(doc, doc.indexOf("b^2"));
    expect(eq?.display).toBe(true);
    expect(eq?.tex).toContain("a^2 + b^2 = c^2");

    const al = findMathAtOffset(doc, doc.indexOf("\\sqrt{x}"));
    expect(al?.display).toBe(true);
    expect(al?.tex).toContain("g(x) &= \\sqrt{x}");
  });

  it("ignores escaped \\$ and math inside % comments", () => {
    const doc = [
      "The price is \\$50 and \\$100, while $x + y = 1$ is math.",
      "% Commented math $a + b = c$ should be ignored",
      "Real math: $z = 2$.",
    ].join("\n");

    expect(findMathAtOffset(doc, doc.indexOf("50"))).toBeNull();
    expect(findMathAtOffset(doc, doc.indexOf("100"))).toBeNull();
    expect(findMathAtOffset(doc, doc.indexOf("a + b"))).toBeNull();

    const real1 = findMathAtOffset(doc, doc.indexOf("x + y"));
    expect(real1?.tex).toBe("x + y = 1");

    const real2 = findMathAtOffset(doc, doc.indexOf("z = 2"));
    expect(real2?.tex).toBe("z = 2");
  });

  it("strips inline % comments inside multi-line display environments", () => {
    const doc = [
      "\\begin{equation*}",
      "  x + y = z % comment with \\end{equation*}",
      "\\end{equation*}",
    ].join("\n");

    const res = findMathAtOffset(doc, doc.indexOf("x + y"));
    expect(res?.display).toBe(true);
    expect(res?.tex).toBe("x + y = z");
  });

  it("does not let an unclosed $ cross a blank line", () => {
    const doc = "Typo $unclosed\n\nNext paragraph $valid = 1$ end.";
    expect(findMathAtOffset(doc, doc.indexOf("unclosed"))).toBeNull();
    expect(findMathAtOffset(doc, doc.indexOf("valid"))?.tex).toBe("valid = 1");
  });
});

describe("renderLatexMathHtml", () => {
  it("renders fractions (\\frac, \\dfrac, \\tfrac) including nested ones", () => {
    const html = renderLatexMathHtml("\\frac{a + b}{c} + \\dfrac{1}{\\tfrac{x}{y}}");
    expect(html).toContain("inline-flex");
    expect(html).toContain("border-b");
    expect(html).toContain("a + b");
    expect(html).toContain("x");
    expect(html).toContain("y");
  });

  it("renders square roots and nth roots", () => {
    const sq = renderLatexMathHtml("\\sqrt{x^2 + 1}");
    expect(sq).toContain("√");
    expect(sq).toContain("border-t");
    expect(sq).toContain("<sup");

    const cube = renderLatexMathHtml("\\sqrt[3]{27}");
    expect(cube).toContain("3");
    expect(cube).toContain("√");
    expect(cube).toContain("27");
  });

  it("handles recursive brace-aware superscripts and subscripts", () => {
    const html = renderLatexMathHtml("e^{x^{2} + y_{i}}");
    expect(html).toMatch(/e<sup[^>]*>x<sup[^>]*>2<\/sup> \+ y<sub[^>]*>i<\/sub><\/sup>/);

    const single = renderLatexMathHtml("x_i^2");
    expect(single).toMatch(/x<sub[^>]*>i<\/sub><sup[^>]*>2<\/sup>/);
  });

  it("renders blackboard bold, bold, upright text, and calligraphic styles", () => {
    const bb = renderLatexMathHtml("\\mathbb{R} \\mathbb{N} \\mathbb{Z} \\mathbb{Q} \\mathbb{C} \\mathbb{E} \\mathbb{P}");
    expect(bb).toContain("ℝ");
    expect(bb).toContain("ℕ");
    expect(bb).toContain("ℤ");
    expect(bb).toContain("ℚ");
    expect(bb).toContain("ℂ");
    expect(bb).toContain("𝔼");
    expect(bb).toContain("ℙ");

    expect(renderLatexMathHtml("\\mathbf{W} + \\boldsymbol{\\theta}")).toContain("<strong");
    expect(renderLatexMathHtml("\\mathbf{W} + \\boldsymbol{\\theta}")).toContain("θ");

    const txt = renderLatexMathHtml("\\text{if } x > 0 \\text{ and } \\mathrm{Re}(z)");
    expect(txt).toContain("font-style:normal");
    expect(txt).toContain("if ");
    expect(txt).toContain("Re");

    const cal = renderLatexMathHtml("\\mathcal{L}");
    expect(cal).toContain("italic");
    expect(cal).toContain("L");
  });

  it("renders Greek letters, operators, relations, arrows, and accents", () => {
    const greek = renderLatexMathHtml(
      "\\alpha \\beta \\gamma \\varepsilon \\varphi \\vartheta \\Gamma \\Delta \\Sigma \\Omega",
    );
    for (const sym of ["α", "β", "γ", "ε", "φ", "ϑ", "Γ", "Δ", "Σ", "Ω"]) {
      expect(greek).toContain(sym);
    }

    const ops = renderLatexMathHtml(
      "\\sum_{i=1}^{\\infty} \\prod \\int \\oint \\partial \\nabla \\pm \\times \\cdot \\otimes \\oplus \\leq \\geq \\neq \\approx \\equiv \\in \\notin \\subseteq \\cup \\cap \\emptyset \\forall \\exists \\neg \\land \\lor \\to \\leftrightarrow \\Rightarrow \\Leftrightarrow \\mapsto \\cdots",
    );
    for (const sym of [
      "∑",
      "∞",
      "∏",
      "∫",
      "∮",
      "∂",
      "∇",
      "±",
      "×",
      "·",
      "⊗",
      "⊕",
      "≤",
      "≥",
      "≠",
      "≈",
      "≡",
      "∈",
      "∉",
      "⊆",
      "∪",
      "∩",
      "∅",
      "∀",
      "∃",
      "¬",
      "∧",
      "∨",
      "→",
      "↔",
      "⇒",
      "⇔",
      "↦",
      "⋯",
    ]) {
      expect(ops).toContain(sym);
    }

    const accents = renderLatexMathHtml("\\hat{y} + \\tilde{x} + \\vec{v} + \\bar{z}");
    expect(accents).toContain("y\u0302");
    expect(accents).toContain("x\u0303");
    expect(accents).toContain("v\u20D7");
    expect(accents).toContain("border-top:1px solid currentColor");
    expect(accents).toContain("z");
  });

  it("safely escapes HTML and prevents XSS injection", () => {
    const payload = '<script>alert("xss")</script> + \\text{<img src=x onerror=alert(1)>} + a < b';
    const html = renderLatexMathHtml(payload);

    expect(html).not.toContain("<script");
    expect(html).not.toContain("</script>");
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;");
    expect(html).toContain("&gt;");
    expect(html).toContain("&quot;xss&quot;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("strips \\label{...} cleanly from rendered preview", () => {
    const html = renderLatexMathHtml("E = mc^2 \\label{eq:energy}");
    expect(html).not.toContain("eq:energy");
    expect(html).toContain("E");
  });
});

describe("latexMathHoverExtension", () => {
  it("constructs a CodeMirror hoverTooltip extension cleanly", () => {
    const ext = latexMathHoverExtension();
    expect(ext).toBeDefined();
  });
});
