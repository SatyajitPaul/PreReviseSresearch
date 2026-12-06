import { autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import { highlightSelectionMatches, searchKeymap } from "@codemirror/search";
import {
  Compartment,
  EditorSelection,
  EditorState,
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
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import type { Problem } from "@/lib/types";
import { latexCompletions, type CompletionData } from "./latex/completions";
import { editorTheme, latexHighlighting, latexLanguage } from "./latex/language";

export interface EditorHandle {
  /** Show `path` (content loaded by the caller if new) and optionally jump to a line. */
  show: (path: string, content: string | null, line?: number) => void;
  /** Remove a file's cached state (closed tab / deleted file). */
  forget: (path: string) => void;
  rename: (from: string, to: string) => void;
  insert: (text: string) => void;
  cursorLine: () => number;
  focus: () => void;
  has: (path: string) => boolean;
  content: (path: string) => string | null;
}

interface Props {
  fontSize: number;
  vimMode: boolean;
  problems: Problem[];
  activePath: string | null;
  completionData: CompletionData;
  onChange: (path: string, content: string) => void;
  onCursorLine?: (line: number) => void;
  keys: {
    save: () => void;
    compile: () => void;
    syncToPdf: () => void;
    cite: () => void;
  };
}

// Brief highlight on the line we jumped to (inverse search, outline clicks).
const flashEffect = StateEffect.define<number | null>();
const flashField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    deco = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(flashEffect)) {
        deco =
          e.value == null
            ? Decoration.none
            : Decoration.set([Decoration.line({ class: "cm-sync-flash" }).range(e.value)]);
      }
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

export const Editor = forwardRef<EditorHandle, Props>(function Editor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef(new Map<string, EditorState>());
  const current = useRef<string | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const vimComp = useRef(new Compartment());
  const fontComp = useRef(new Compartment());

  function extensions() {
    const k = () => latest.current.keys;
    return [
      vimComp.current.of(vimExtension(latest.current.vimMode)),
      fontComp.current.of(EditorView.theme({ "&": { fontSize: `${latest.current.fontSize}px` } })),
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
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
        { key: "Mod-Enter", preventDefault: true, run: () => (k().compile(), true) },
        { key: "Mod-j", preventDefault: true, run: () => (k().syncToPdf(), true) },
        { key: "Mod-Shift-c", preventDefault: true, run: () => (k().cite(), true) },
        ...closeBracketsKeymap,
        ...completionKeymap,
        ...searchKeymap,
        ...historyKeymap,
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
    return () => view.current?.destroy();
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
          message: p.message,
        };
      });
    v.dispatch(setDiagnostics(v.state, diags));
  }, [props.problems, props.activePath]);

  function gotoLine(line: number) {
    const v = view.current!;
    const ln = v.state.doc.line(Math.max(1, Math.min(line, v.state.doc.lines)));
    v.dispatch({
      selection: EditorSelection.cursor(ln.from),
      effects: [EditorView.scrollIntoView(ln.from, { y: "center" }), flashEffect.of(ln.from)],
    });
    setTimeout(() => view.current?.dispatch({ effects: flashEffect.of(null) }), 1400);
    v.focus();
  }

  useImperativeHandle(ref, () => ({
    show(path, content, line) {
      const v = view.current!;
      if (current.current !== path) {
        if (current.current) states.current.set(current.current, v.state);
        let st = states.current.get(path);
        if (!st) {
          st = EditorState.create({ doc: content ?? "", extensions: extensions() });
          states.current.set(path, st);
        }
        current.current = path;
        v.setState(st);
      }
      if (line) gotoLine(line);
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
  }));

  return <div ref={host} className="h-full min-h-0 overflow-hidden" />;
});
