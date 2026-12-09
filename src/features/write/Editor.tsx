import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { highlightSelectionMatches } from "@codemirror/search";
import {
  Compartment,
  EditorSelection,
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
} from "@codemirror/view";
import { forwardRef, memo, useEffect, useImperativeHandle, useRef } from "react";
import type { AiFlaggedSpan, Problem } from "@/lib/types";
import { latexCompletions, type CompletionData } from "./latex/completions";
import { editorTheme, latexHighlighting, latexLanguage } from "./latex/language";
import { latexMathHoverExtension } from "./latex/mathPreview";
import type { TextMatch } from "./findReplace";

export type FlashKind = "sync" | "error" | "warn";

export interface EditorHandle {
  /** Show `path` (content loaded by the caller if new) and optionally jump to a line. */
  show: (path: string, content: string | null, line?: number, flash?: FlashKind) => void;
  /** Clear cached tab states and rebind the active file (used when entering/leaving Live Collab). */
  rebind: (path: string | null, content: string | null) => void;
  /** Remove a file's cached state (closed tab / deleted file). */
  forget: (path: string) => void;
  rename: (from: string, to: string) => void;
  insert: (text: string) => void;
  cursorLine: () => number;
  focus: () => void;
  has: (path: string) => boolean;
  content: (path: string) => string | null;
  selectRange: (from: number, to: number) => void;
  replaceRange: (from: number, to: number, text: string) => void;
  replaceAllRanges: (edits: { from: number; to: number; insert: string }[]) => void;
  selectionRange: () => { from: number; to: number } | null;
  selectedText: () => string;
  setSearchHighlights: (matches: TextMatch[], activeIndex: number) => void;
}

interface Props {
  fontSize: number;
  vimMode: boolean;
  problems: Problem[];
  aiSpans?: AiFlaggedSpan[];
  showAiHighlights?: boolean;
  activePath: string | null;
  completionData: CompletionData;
  getCollabExtension?: (
    path: string,
    initialDoc: string,
  ) => { doc: string; extension: Extension } | null;
  onChange: (path: string, content: string) => void;
  onCursorLine?: (line: number) => void;
  keys: {
    save: () => void;
    compile: () => void;
    syncToPdf: () => void;
    cite: () => void;
    snapshot: () => void;
    find: () => void;
    replace: () => void;
  };
}

// Brief highlight on the line we jumped to (inverse search, outline, problems panel).
const flashEffect = StateEffect.define<{ pos: number; kind: FlashKind } | null>();
const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(flashEffect)) {
        if (!e.value) {
          deco = Decoration.none;
        } else {
          const cls =
            e.value.kind === "error"
              ? "cm-problem-flash-error"
              : e.value.kind === "warn"
                ? "cm-problem-flash-warn"
                : "cm-sync-flash";
          deco = Decoration.set([Decoration.line({ class: cls }).range(e.value.pos)]);
        }
      }
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// Smart Find & Replace match highlights.
const searchDecoEffect = StateEffect.define<DecorationSet>();
const searchDecoField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(searchDecoEffect)) deco = e.value;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// Inline AI Detector line highlights.
const aiDecoEffect = StateEffect.define<DecorationSet>();
const aiDecoField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(aiDecoEffect)) deco = e.value;
    }
    return deco;
  },
  provide: (f) => EditorView.decorations.from(f),
});

// Vim bindings are large and rarely enabled: load them on demand into their own chunk.
let vimExt: (() => Extension) | null = null;
let vimLoading: Promise<void> | null = null;
function loadVim(): Promise<void> {
  vimLoading ??= import("@replit/codemirror-vim").then((m) => {
    vimExt = m.vim;
  });
  return vimLoading;
}
const vimExtension = (on: boolean): Extension => (on && vimExt ? vimExt() : []);

export const Editor = memo(forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const current = useRef<string | null>(null);
  const flashTimer = useRef<number | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const vimComp = useRef(new Compartment());
  const fontComp = useRef(new Compartment());

  function extensions(collabExt?: Extension | null) {
    const k = () => latest.current.keys;
    return [
      vimComp.current.of(vimExtension(latest.current.vimMode)),
      fontComp.current.of(EditorView.theme({ "&": { fontSize: `${latest.current.fontSize}px` } })),
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      ...(collabExt ? [collabExt] : [history()]),
      drawSelection(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightSelectionMatches(),
      EditorView.lineWrapping,
      latexLanguage,
      latexHighlighting,
      editorTheme,
      lintGutter(),
      flashField,
      searchDecoField,
      aiDecoField,
      latexMathHoverExtension(),
      autocompletion({
        override: latexCompletions({
          items: () => latest.current.completionData.items(),
          labels: () => latest.current.completionData.labels(),
          files: () => latest.current.completionData.files(),
        }),
        activateOnTyping: true,
        icons: false,
      }),
      keymap.of([
        { key: "Mod-s", preventDefault: true, run: () => (k().save(), true) },
        { key: "Mod-Shift-s", preventDefault: true, run: () => (k().snapshot(), true) },
        { key: "Mod-Enter", preventDefault: true, run: () => (k().compile(), true) },
        { key: "Mod-j", preventDefault: true, run: () => (k().syncToPdf(), true) },
        { key: "Mod-Shift-c", preventDefault: true, run: () => (k().cite(), true) },
        { key: "Mod-f", preventDefault: true, run: () => (k().find(), true) },
        { key: "Mod-h", preventDefault: true, run: () => (k().replace(), true) },
        { key: "Mod-Alt-f", preventDefault: true, run: () => (k().replace(), true) },
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...(collabExt ? [] : historyKeymap),
        indentWithTab,
        ...defaultKeymap,
      ]),
      EditorView.updateListener.of((u) => {
        const path = current.current;
        if (!path) return;
        if (u.docChanged) latest.current.onChange(path, u.state.doc.toString());
        if (u.selectionSet || u.docChanged) {
          latest.current.onCursorLine?.(u.state.doc.lineAt(u.state.selection.main.head).number);
        }
      }),
    ];
  }

  useEffect(() => {
    view.current = new EditorView({
      parent: host.current!,
      state: EditorState.create({ doc: "", extensions: extensions() }),
    });
    return () => {
      if (flashTimer.current != null) {
        clearTimeout(flashTimer.current);
        flashTimer.current = null;
      }
      view.current?.destroy();
      view.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live-reconfigure vim mode and font size on every cached state too.
  useEffect(() => {
    let cancelled = false;
    const apply = () => {
      if (cancelled) return;
      const effects = [
        vimComp.current.reconfigure(vimExtension(props.vimMode)),
        fontComp.current.reconfigure(EditorView.theme({ "&": { fontSize: `${props.fontSize}px` } })),
      ];
      view.current?.dispatch({ effects });
      for (const [p, st] of states.current) {
        if (p !== current.current) states.current.set(p, st.update({ effects }).state);
      }
    };
    if (props.vimMode && !vimExt) loadVim().then(apply, () => {});
    else apply();
    return () => {
      cancelled = true;
    };
  }, [props.vimMode, props.fontSize]);

  // Diagnostics for the visible file.
  useEffect(() => {
    const v = view.current;
    if (!v || !props.activePath) return;
    const doc = v.state.doc;
    const diags: Diagnostic[] = props.problems
      .filter((p) => p.file === props.activePath && p.line && p.line <= doc.lines)
      .map((p) => {
        const line = doc.line(p.line!);
        return {
          from: line.from,
          to: Math.max(line.from, line.to),
          severity: p.severity === "error" ? "error" : p.severity === "warning" ? "warning" : "info",
          message: p.suggestion ? `${p.message}\nFix: ${p.suggestion}` : p.message,
        };
      });
    v.dispatch(setDiagnostics(v.state, diags));
  }, [props.problems, props.activePath]);

  // Inline AI Detector line highlights for the visible file.
  useEffect(() => {
    const v = view.current;
    if (!v || !props.activePath) return;
    if (!props.showAiHighlights || !props.aiSpans?.length) {
      v.dispatch({ effects: aiDecoEffect.of(Decoration.none) });
      return;
    }
    const doc = v.state.doc;
    const lineClasses = new Map<number, "moderate" | "high">();
    for (const sp of props.aiSpans) {
      if (sp.file !== props.activePath || !sp.startLine) continue;
      const start = Math.max(1, Math.min(sp.startLine, doc.lines));
      const end = Math.max(start, Math.min(sp.endLine ?? start, doc.lines));
      for (let ln = start; ln <= end; ln++) {
        const prev = lineClasses.get(ln);
        if (prev !== "high") lineClasses.set(ln, sp.confidence);
      }
    }
    const sortedLines = [...lineClasses.entries()].sort((a, b) => a[0] - b[0]);
    const builder = new RangeSetBuilder<Decoration>();
    for (const [ln, conf] of sortedLines) {
      const line = doc.line(ln);
      builder.add(
        line.from,
        line.from,
        Decoration.line({ class: conf === "high" ? "cm-ai-high" : "cm-ai-moderate" }),
      );
    }
    v.dispatch({ effects: aiDecoEffect.of(builder.finish()) });
  }, [props.aiSpans, props.showAiHighlights, props.activePath]);

  function gotoLine(line: number, kind: FlashKind = "sync") {
    const v = view.current;
    if (!v) return;
    const ln = v.state.doc.line(Math.max(1, Math.min(line, v.state.doc.lines)));
    v.dispatch({
      selection: EditorSelection.cursor(ln.from),
      effects: [EditorView.scrollIntoView(ln.from, { y: "center" }), flashEffect.of({ pos: ln.from, kind })],
    });
    if (flashTimer.current != null) clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => {
      flashTimer.current = null;
      view.current?.dispatch({ effects: flashEffect.of(null) });
    }, 1600);
    v.focus();
  }

  useImperativeHandle(ref, () => ({
    show(path, content, line, flash = "sync") {
      const v = view.current!;
      if (current.current !== path) {
        if (current.current) states.current.set(current.current, v.state);
        let st = states.current.get(path);
        if (!st) {
          const bound = latest.current.getCollabExtension?.(path, content ?? "") ?? null;
          st = EditorState.create({
            doc: bound ? bound.doc : (content ?? ""),
            extensions: extensions(bound?.extension),
          });
          states.current.set(path, st);
        }
        current.current = path;
        v.setState(st);
      }
      if (line) gotoLine(line, flash);
    },
    rebind(path, content) {
      const v = view.current;
      if (!v) return;
      const prevHead = current.current === path ? v.state.selection.main.head : null;
      states.current.clear();
      current.current = null;
      if (path) {
        const bound = latest.current.getCollabExtension?.(path, content ?? "") ?? null;
        const docText = bound ? bound.doc : (content ?? "");
        const clampedHead = prevHead != null ? Math.min(prevHead, docText.length) : 0;
        const st = EditorState.create({
          doc: docText,
          selection: prevHead != null ? EditorSelection.cursor(clampedHead) : undefined,
          extensions: extensions(bound?.extension),
        });
        states.current.set(path, st);
        current.current = path;
        v.setState(st);
      }
    },
    forget(path) {
      states.current.delete(path);
      if (current.current === path) current.current = null;
    },
    rename(from, to) {
      for (const [p, st] of [...states.current]) {
        if (p === from || p.startsWith(from + "/")) {
          states.current.delete(p);
          states.current.set(to + p.slice(from.length), st);
        }
      }
      if (current.current && (current.current === from || current.current.startsWith(from + "/"))) {
        current.current = to + current.current.slice(from.length);
      }
    },
    insert(text) {
      const v = view.current!;
      v.dispatch(v.state.replaceSelection(text));
      v.focus();
    },
    cursorLine() {
      const v = view.current!;
      return v.state.doc.lineAt(v.state.selection.main.head).number;
    },
    focus() {
      view.current?.focus();
    },
    has(path) {
      return states.current.has(path) || current.current === path;
    },
    content(path) {
      if (current.current === path) return view.current!.state.doc.toString();
      return states.current.get(path)?.doc.toString() ?? null;
    },
    selectRange(from, to) {
      const v = view.current;
      if (!v) return;
      const len = v.state.doc.length;
      const a = Math.max(0, Math.min(from, len));
      const b = Math.max(a, Math.min(to, len));
      v.dispatch({
        selection: EditorSelection.range(a, b),
        effects: EditorView.scrollIntoView(a, { y: "center" }),
      });
    },
    replaceRange(from, to, text) {
      const v = view.current;
      if (!v) return;
      const len = v.state.doc.length;
      const a = Math.max(0, Math.min(from, len));
      const b = Math.max(a, Math.min(to, len));
      v.dispatch({
        changes: { from: a, to: b, insert: text },
        selection: EditorSelection.cursor(a + text.length),
        effects: EditorView.scrollIntoView(a, { y: "center" }),
      });
    },
    replaceAllRanges(edits) {
      const v = view.current;
      if (!v || edits.length === 0) return;
      const len = v.state.doc.length;
      const changes = edits
        .filter((e) => e.from >= 0 && e.to <= len && e.from <= e.to)
        .map((e) => ({ from: e.from, to: e.to, insert: e.insert }));
      if (changes.length === 0) return;
      v.dispatch({ changes });
    },
    selectionRange() {
      const v = view.current;
      if (!v) return null;
      const main = v.state.selection.main;
      return main.to > main.from ? { from: main.from, to: main.to } : null;
    },
    selectedText() {
      const v = view.current;
      if (!v) return "";
      const main = v.state.selection.main;
      if (main.to <= main.from) return "";
      const txt = v.state.sliceDoc(main.from, main.to);
      return txt.includes("\n") ? "" : txt;
    },
    setSearchHighlights(matches, activeIndex) {
      const v = view.current;
      if (!v) return;
      if (!matches.length) {
        v.dispatch({ effects: searchDecoEffect.of(Decoration.none) });
        return;
      }
      const len = v.state.doc.length;
      const builder = new RangeSetBuilder<Decoration>();
      for (let i = 0; i < matches.length; i++) {
        const m = matches[i];
        if (m.from < 0 || m.to > len || m.from >= m.to) continue;
        builder.add(
          m.from,
          m.to,
          Decoration.mark({
            class: i === activeIndex ? "cm-smart-match-current" : "cm-smart-match",
          }),
        );
      }
      v.dispatch({ effects: searchDecoEffect.of(builder.finish()) });
    },
  }));

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
}));
