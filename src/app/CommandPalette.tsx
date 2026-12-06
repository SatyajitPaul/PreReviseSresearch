import clsx from "clsx";
import {
  BookOpen,
  FileText,
  KanbanSquare,
  Maximize2,
  Moon,
  Network,
  PenLine,
  Search,
  Settings,
  Sparkles,
  Sun,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Kbd } from "@/components/ui";
import { useItems, useProjects, useSaveSettings, useSettings } from "@/lib/queries";
import { useWorkspace } from "@/features/write/store";
import { filterCommands, type CommandCategory, type CommandEntry } from "./commandPaletteLogic";

const CATEGORY_ORDER: CommandCategory[] = ["Navigation", "Manuscripts", "Papers", "Actions"];

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { data: items = [] } = useItems({});
  const { data: projects = [] } = useProjects();
  const { data: settings } = useSettings();
  const saveSettings = useSaveSettings();
  const zenMode = useWorkspace((s) => s.zenMode);
  const setZenMode = useWorkspace((s) => s.setZenMode);

  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const entries = useMemo<CommandEntry[]>(() => {
    const out: CommandEntry[] = [
      {
        id: "nav-library",
        category: "Navigation",
        title: "Go to Library",
        subtitle: "Papers, collections, tags and PDFs",
        keywords: "references zotero bibtex pdf",
        run: () => navigate("/library"),
      },
      {
        id: "nav-write",
        category: "Navigation",
        title: "Go to Write",
        subtitle: "LaTeX manuscripts and templates",
        keywords: "latex editor papers",
        run: () => navigate("/write"),
      },
      {
        id: "nav-tracker",
        category: "Navigation",
        title: "Go to Submission Tracker",
        subtitle: "Kanban board, deadlines and peer reviews",
        keywords: "kanban hub reviews",
        run: () => navigate("/tracker"),
      },
      {
        id: "nav-graph",
        category: "Navigation",
        title: "Go to Knowledge Graph",
        subtitle: "Interactive Library ↔ Manuscript connection graph",
        keywords: "graph network visualization citations collections",
        run: () => navigate("/graph"),
      },
      {
        id: "nav-settings",
        category: "Navigation",
        title: "Go to Settings",
        subtitle: "Theme, font size, Vim mode and updates",
        keywords: "preferences config updates",
        run: () => navigate("/settings"),
      },
    ];

    for (const p of projects) {
      out.push({
        id: `proj-write-${p.id}`,
        category: "Manuscripts",
        title: p.title,
        subtitle: `Open in LaTeX Editor · ${p.venue || "No venue"}`,
        keywords: `write latex editor ${p.slug} ${p.venue} ${p.stage}`,
        run: () => navigate(`/write/${p.id}`),
      });
      out.push({
        id: `proj-hub-${p.id}`,
        category: "Manuscripts",
        title: `${p.title} — Research Hub`,
        subtitle: "Notes, brainstorm, discussion, papers, reviews & snapshots",
        keywords: `tracker hub notes reviews snapshots checklist ${p.slug}`,
        run: () => navigate(`/tracker/${p.id}`),
      });
      out.push({
        id: `proj-ai-${p.id}`,
        category: "Manuscripts",
        title: `${p.title} — Run Offline AI Scan`,
        subtitle: "Open editor and analyze manuscript writing signals",
        keywords: `ai detector scan ${p.slug}`,
        run: () => navigate(`/write/${p.id}?ai=1`),
      });
    }

    for (const it of items) {
      const authors = it.authors.slice(0, 2).join(", ");
      const meta = [authors, it.year, it.citekey].filter(Boolean).join(" · ");
      if (it.pdfPath) {
        out.push({
          id: `item-read-${it.id}`,
          category: "Papers",
          title: it.title || it.citekey,
          subtitle: `Read PDF · ${meta}`,
          keywords: `pdf read paper ${it.citekey} ${it.doi ?? ""} ${it.arxivId ?? ""} ${it.venue}`,
          run: () => navigate(`/read/${it.id}`),
        });
      } else {
        out.push({
          id: `item-lib-${it.id}`,
          category: "Papers",
          title: it.title || it.citekey,
          subtitle: `View in Library (no PDF) · ${meta}`,
          keywords: `library paper ${it.citekey} ${it.doi ?? ""} ${it.venue}`,
          run: () => navigate("/library"),
        });
      }
    }

    if (location.pathname.startsWith("/write/")) {
      out.push({
        id: "act-zen",
        category: "Actions",
        title: zenMode ? "Exit Zen Writing Mode" : "Enter Zen Writing Mode",
        subtitle: "Distraction-free LaTeX writing canvas",
        keywords: "focus fullscreen distraction free zen",
        shortcut: "⌘⇧Z",
        run: () => setZenMode(!zenMode),
      });
    }

    if (settings) {
      const nextTheme = settings.theme === "dark" ? "light" : "dark";
      out.push({
        id: "act-theme",
        category: "Actions",
        title: `Switch to ${nextTheme === "dark" ? "Dark" : "Light"} Theme`,
        subtitle: `Currently ${settings.theme}`,
        keywords: "theme appearance dark light mode",
        run: () => saveSettings.mutate({ ...settings, theme: nextTheme }),
      });
    }

    return out;
  }, [items, projects, settings, saveSettings, navigate, location.pathname, zenMode, setZenMode]);

  const results = useMemo(() => filterCommands(entries, query, 40), [entries, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-cmd-idx="${activeIdx}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  if (!open) return null;

  const grouped = new Map<CommandCategory, { entry: CommandEntry; flatIdx: number }[]>();
  results.forEach((entry, flatIdx) => {
    const arr = grouped.get(entry.category) ?? [];
    arr.push({ entry, flatIdx });
    grouped.set(entry.category, arr);
  });

  const execute = (entry: CommandEntry | undefined) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  const iconFor = (entry: CommandEntry) => {
    if (entry.id === "nav-library") return <BookOpen size={14} />;
    if (entry.id === "nav-write") return <PenLine size={14} />;
    if (entry.id === "nav-tracker") return <KanbanSquare size={14} />;
    if (entry.id === "nav-graph") return <Network size={14} />;
    if (entry.id === "nav-settings") return <Settings size={14} />;
    if (entry.id === "act-zen") return <Maximize2 size={14} />;
    if (entry.id === "act-theme") return settings?.theme === "dark" ? <Sun size={14} /> : <Moon size={14} />;
    if (entry.id.startsWith("proj-ai-")) return <Sparkles size={14} />;
    if (entry.category === "Manuscripts") return <PenLine size={14} />;
    return <FileText size={14} />;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 pt-[12vh] backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Command palette"
        className="flex w-full max-w-xl flex-col overflow-hidden rounded-xl border border-line bg-panel shadow-2xl"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => (results.length ? (i + 1) % results.length : 0));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
          } else if (e.key === "Enter") {
            e.preventDefault();
            execute(results[activeIdx]);
          }
        }}
      >
        <div className="flex items-center gap-2 border-b border-line px-3.5 py-2.5">
          <Search size={15} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a paper, manuscript, Research Hub, or action…"
            className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink placeholder:text-muted focus:outline-none"
          />
          <Kbd>Esc</Kbd>
        </div>

        <div ref={listRef} className="max-h-[55vh] overflow-y-auto p-1.5">
          {results.length === 0 ? (
            <div className="px-3 py-8 text-center text-[12.5px] text-muted">
              No matching papers, manuscripts, or commands.
            </div>
          ) : (
            CATEGORY_ORDER.filter((c) => grouped.has(c)).map((cat) => (
              <div key={cat} className="mb-1.5 last:mb-0">
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  {cat}
                </div>
                {grouped.get(cat)!.map(({ entry, flatIdx }) => (
                  <button
                    key={entry.id}
                    type="button"
                    data-cmd-idx={flatIdx}
                    onMouseEnter={() => setActiveIdx(flatIdx)}
                    onClick={() => execute(entry)}
                    className={clsx(
                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition",
                      flatIdx === activeIdx
                        ? "bg-accent-soft text-ink"
                        : "text-ink/90 hover:bg-sunken",
                    )}
                  >
                    <span
                      className={clsx(
                        "shrink-0",
                        flatIdx === activeIdx ? "text-accent" : "text-muted",
                      )}
                    >
                      {iconFor(entry)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13px] font-medium leading-tight">
                        {entry.title}
                      </div>
                      {entry.subtitle && (
                        <div className="truncate text-[11px] text-muted">{entry.subtitle}</div>
                      )}
                    </div>
                    {entry.shortcut && <Kbd>{entry.shortcut}</Kbd>}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-sunken/60 px-3 py-1.5 text-[11px] text-muted">
          <span>
            <Kbd>↑↓</Kbd> navigate · <Kbd>↵</Kbd> open
          </span>
          <span>
            <Kbd>⌘P</Kbd> / <Kbd>⌘K</Kbd> command palette
          </span>
        </div>
      </div>
    </div>
  );
}
