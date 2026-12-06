import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

export const latexLanguage = StreamLanguage.define(stex);

// Colours read CSS variables so the editor follows light/dark theme automatically.
const highlight = HighlightStyle.define([
  { tag: t.keyword, color: "var(--cm-keyword)" }, // \commands
  { tag: [t.tagName, t.typeName], color: "var(--cm-env)" }, // environment names
  { tag: t.atom, color: "var(--cm-atom)" },
  { tag: [t.bracket, t.brace, t.squareBracket], color: "var(--cm-bracket)" },
  { tag: t.comment, color: "var(--cm-comment)", fontStyle: "italic" },
  { tag: [t.string, t.special(t.string)], color: "var(--cm-math)" }, // $math$
  { tag: t.number, color: "var(--cm-number)" },
  { tag: t.variableName, color: "var(--cm-arg)" },
  { tag: t.invalid, color: "var(--color-danger)" },
]);

export const editorTheme = EditorView.theme({
  "&": {
    height: "100%",
    backgroundColor: "var(--color-panel)",
    color: "var(--color-ink)",
  },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "1.65",
  },
  ".cm-content": { padding: "12px 0", caretColor: "var(--color-accent)" },
  ".cm-line": { padding: "0 16px 0 8px" },
  ".cm-gutters": {
    backgroundColor: "var(--color-panel)",
    color: "var(--color-muted)",
    border: "none",
    opacity: "0.7",
  },
  ".cm-activeLine": { backgroundColor: "color-mix(in srgb, var(--color-accent-soft) 45%, transparent)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--color-ink)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in srgb, var(--color-accent) 25%, transparent) !important",
  },
  ".cm-cursor": { borderLeftColor: "var(--color-accent)", borderLeftWidth: "2px" },
  ".cm-matchingBracket": {
    backgroundColor: "var(--color-accent-soft)",
    outline: "1px solid color-mix(in srgb, var(--color-accent) 40%, transparent)",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--color-panel)",
    border: "1px solid var(--color-line)",
    borderRadius: "8px",
    boxShadow: "0 8px 24px rgba(0,0,0,0.15)",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-sans)", maxHeight: "18em" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "3px 8px !important" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
    backgroundColor: "var(--color-accent-soft)",
    color: "var(--color-ink)",
  },
  ".cm-completionLabel": { fontFamily: "var(--font-mono)", fontSize: "12px" },
  ".cm-completionDetail": { color: "var(--color-muted)", fontStyle: "normal", marginLeft: "8px" },
  ".cm-completionInfo": {
    padding: "8px 10px",
    maxWidth: "340px",
    fontFamily: "var(--font-serif)",
    fontSize: "13px",
    lineHeight: "1.45",
  },
  ".cm-panels": { backgroundColor: "var(--color-sunken)", color: "var(--color-ink)" },
  ".cm-panels input, .cm-panels button": { fontSize: "12px" },
  ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, var(--color-warn) 30%, transparent)" },
  ".cm-searchMatch-selected": { backgroundColor: "color-mix(in srgb, var(--color-warn) 55%, transparent)" },
  ".cm-diagnostic": { fontFamily: "var(--font-sans)", fontSize: "12px" },
  ".cm-lintRange-error": {
    backgroundImage: "none",
    textDecoration: "underline wavy var(--color-danger)",
    textUnderlineOffset: "3px",
  },
  ".cm-lintRange-warning": {
    backgroundImage: "none",
    textDecoration: "underline wavy var(--color-warn)",
    textUnderlineOffset: "3px",
  },
  ".cm-sync-flash": {
    backgroundColor: "color-mix(in srgb, var(--color-warn) 30%, transparent)",
    transition: "background-color 1.2s",
  },
  ".cm-problem-flash-error": {
    backgroundColor: "color-mix(in srgb, var(--color-danger) 24%, transparent)",
    boxShadow: "inset 3px 0 0 var(--color-danger)",
    transition: "background-color 1.4s",
  },
  ".cm-problem-flash-warn": {
    backgroundColor: "color-mix(in srgb, var(--color-warn) 26%, transparent)",
    boxShadow: "inset 3px 0 0 var(--color-warn)",
    transition: "background-color 1.4s",
  },
  ".cm-smart-match": {
    backgroundColor: "color-mix(in srgb, var(--color-warn) 28%, transparent)",
    borderRadius: "2px",
  },
  ".cm-smart-match-current": {
    backgroundColor: "color-mix(in srgb, var(--color-accent) 38%, transparent)",
    outline: "1px solid var(--color-accent)",
    borderRadius: "2px",
  },
  ".cm-ai-moderate": {
    backgroundColor: "color-mix(in srgb, var(--color-warn) 16%, transparent)",
    boxShadow: "inset 3px 0 0 var(--color-warn)",
  },
  ".cm-ai-high": {
    backgroundColor: "color-mix(in srgb, var(--color-danger) 16%, transparent)",
    boxShadow: "inset 3px 0 0 var(--color-danger)",
  },
});

export const latexHighlighting = syntaxHighlighting(highlight);
