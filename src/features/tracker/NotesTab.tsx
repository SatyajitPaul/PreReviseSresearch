import clsx from "clsx";
import {
  BookOpen,
  Check,
  CheckSquare,
  FileText,
  MessagesSquare,
  Plus,
  Square,
  StickyNote,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AiScoreBadge } from "@/components/AiDetectorPanel";
import { Button, Input } from "@/components/ui";
import { toast } from "@/components/toast";
import { errorMessage } from "@/lib/ipc";
import { BEFORE_UPDATE_EVENT } from "@/lib/updater";
import {
  useCreateProjectTask,
  useDeleteProjectTask,
  useProjectNote,
  useProjectReadiness,
  useProjectTasks,
  useSaveProjectNote,
  useUpdateProjectTask,
} from "@/lib/queries";
import type { Project } from "@/lib/types";

function localDateIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

const NOTE_TEMPLATES: { label: string; build: () => string }[] = [
  {
    label: "+ Meeting notes",
    build: () => `\n## Meeting — ${localDateIso()}\n- Attendees:\n- Key feedback:\n- Next actions:\n`,
  },
  {
    label: "+ Experiment log",
    build: () => "\n## Experiment Log\n- Dataset / split:\n- Setup / hyperparams:\n- Result:\n- Takeaway:\n",
  },
  {
    label: "+ Abstract draft",
    build: () =>
      "\n## Abstract Draft\n- **Context / Problem:** \n- **Gap:** \n- **Method:** \n- **Key Results:** \n- **Impact:** \n",
  },
];

export function NotesTab({
  project,
  onSwitchTab,
}: {
  project: Project;
  onSwitchTab: (tab: string) => void;
}) {
  const navigate = useNavigate();
  const { data: note } = useProjectNote(project.id);
  const saveNote = useSaveProjectNote(project.id);
  const { data: todos = [] } = useProjectTasks(project.id, "todo");
  const { data: readiness } = useProjectReadiness(project.id);
  const createTask = useCreateProjectTask(project.id);
  const updateTask = useUpdateProjectTask(project.id);
  const deleteTask = useDeleteProjectTask(project.id);

  const [body, setBody] = useState("");
  const [savedState, setSavedState] = useState<"idle" | "saving" | "saved">("idle");
  const [newTodo, setNewTodo] = useState("");
  const initializedFor = useRef<number | null>(null);
  const timer = useRef<number | null>(null);
  const pendingBody = useRef<string | null>(null);
  const saveNoteRef = useRef(saveNote);
  saveNoteRef.current = saveNote;

  useEffect(() => {
    if (note === undefined) return;
    if (initializedFor.current !== project.id) {
      initializedFor.current = project.id;
      pendingBody.current = null;
      setBody(note?.body ?? "");
    }
  }, [note, project.id]);

  const flushSave = (nextBody?: string) => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const payload = nextBody !== undefined ? nextBody : pendingBody.current;
    if (payload === null) return;
    pendingBody.current = null;
    setSavedState("saving");
    saveNoteRef.current.mutate(payload, {
      onSuccess: () => setSavedState("saved"),
      onError: (e) => {
        pendingBody.current ??= payload;
        setSavedState("idle");
        toast.error(errorMessage(e));
      },
    });
  };
  const flushRef = useRef(flushSave);
  flushRef.current = flushSave;

  const onBodyChange = (next: string) => {
    setBody(next);
    pendingBody.current = next;
    setSavedState("saving");
    if (timer.current) clearTimeout(timer.current);
    timer.current = window.setTimeout(() => flushRef.current(), 650);
  };

  // Flush any pending unsaved edits when leaving the tab, switching projects, or updating.
  useEffect(() => {
    const onBeforeUpdate = () => flushRef.current();
    window.addEventListener(BEFORE_UPDATE_EVENT, onBeforeUpdate);
    return () => {
      window.removeEventListener(BEFORE_UPDATE_EVENT, onBeforeUpdate);
      flushRef.current();
    };
  }, [project.id]);

  function addTodo() {
    const t = newTodo.trim();
    if (!t) return;
    setNewTodo("");
    createTask.mutate(
      { kind: "todo", category: "Paper", title: t },
      { onError: (e) => toast.error(errorMessage(e)) },
    );
  }

  const openTodos = todos.filter((t) => !t.done).length;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-5xl space-y-5 px-6 py-5">
        {/* Paper Health Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <StatCard
            icon={<FileText size={14} />}
            label="Prose words"
            value={readiness ? readiness.wordCount.toLocaleString() : "—"}
            onClick={() => navigate(`/write/${project.id}`)}
          />
          <StatCard
            icon={<BookOpen size={14} />}
            label="Linked papers"
            value={
              readiness
                ? `${readiness.citedPaperCount} cited / ${readiness.linkedPaperCount} total`
                : "—"
            }
            onClick={() => onSwitchTab("papers")}
          />
          <StatCard
            icon={<MessagesSquare size={14} />}
            label="Open reviews"
            value={readiness ? String(readiness.openComments) : "—"}
            onClick={() => onSwitchTab("reviews")}
          />
          <StatCard
            icon={<CheckSquare size={14} />}
            label="Action items"
            value={`${openTodos} open`}
          />
          <div className="flex flex-col justify-between rounded-xl border border-line bg-panel p-3">
            <div className="text-[11px] font-medium text-muted">Offline AI Check</div>
            <div className="mt-1.5">
              <AiScoreBadge
                score={readiness?.aiScore ?? project.aiScore}
                onClick={() => navigate(`/write/${project.id}?ai=1`)}
              />
            </div>
          </div>
        </div>

        {/* Two-column Notes + Action Items */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {/* Quick Notes Scratchpad */}
          <section className="flex flex-col rounded-xl border border-line bg-panel lg:col-span-2">
            <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
              <StickyNote size={14} className="text-accent" />
              <h2 className="text-[13px] font-semibold">Quick Notes &amp; Scratchpad</h2>
              <span className="text-[11px] text-muted">
                {savedState === "saving"
                  ? "Saving…"
                  : savedState === "saved"
                    ? "Saved"
                    : note?.modifiedAt
                      ? "Autosaved"
                      : ""}
              </span>
              <div className="flex-1" />
              <div className="flex flex-wrap gap-1">
                {NOTE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => onBodyChange((body ? body.trimEnd() + "\n" : "") + tpl.build())}
                    className="rounded border border-line bg-sunken/60 px-2 py-0.5 text-[11px] text-muted hover:border-accent hover:text-ink"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
            <textarea
              value={body}
              onChange={(e) => onBodyChange(e.target.value)}
              onBlur={() => flushSave(body)}
              placeholder="Jot down quick paper notes, key arguments, advisor pointers, experiment observations, or draft snippets (Markdown supported)…"
              className="min-h-[360px] w-full flex-1 resize-y bg-transparent p-4 font-mono text-[12.5px] leading-relaxed text-ink placeholder:text-muted/60 focus:outline-none"
            />
          </section>

          {/* Action Items / Paper TODOs */}
          <section className="flex flex-col rounded-xl border border-line bg-panel">
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <div className="flex items-center gap-2">
                <CheckSquare size={14} className="text-accent" />
                <h2 className="text-[13px] font-semibold">Action Items</h2>
              </div>
              <span className="text-[11px] text-muted">
                {todos.length - openTodos}/{todos.length} done
              </span>
            </div>

            <div className="border-b border-line/70 p-3">
              <div className="flex gap-1.5">
                <Input
                  value={newTodo}
                  onChange={(e) => setNewTodo(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addTodo()}
                  placeholder="Add task (e.g. Run ablation on Fig 3)…"
                />
                <Button size="sm" variant="primary" onClick={addTodo} disabled={!newTodo.trim()}>
                  <Plus size={13} />
                </Button>
              </div>
            </div>

            <div className="min-h-0 flex-1 divide-y divide-line/50 overflow-y-auto">
              {todos.length === 0 ? (
                <div className="p-4 text-[12px] text-muted">
                  Track experiments, figure edits, proof checks, and co-author follow-ups here.
                </div>
              ) : (
                todos.map((t) => (
                  <div
                    key={t.id}
                    className="group flex items-start gap-2 px-3 py-2 text-[12.5px] hover:bg-sunken/40"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        updateTask.mutate({
                          id: t.id,
                          title: t.title,
                          category: t.category,
                          done: !t.done,
                        })
                      }
                      className={clsx(
                        "mt-0.5 shrink-0",
                        t.done ? "text-ok" : "text-muted hover:text-accent",
                      )}
                      aria-label={t.done ? "Mark undone" : "Mark done"}
                    >
                      {t.done ? <Check size={14} /> : <Square size={14} />}
                    </button>
                    <span
                      className={clsx(
                        "flex-1 leading-snug",
                        t.done && "text-muted line-through",
                      )}
                    >
                      {t.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteTask.mutate(t.id)}
                      className="shrink-0 opacity-0 text-muted hover:text-danger group-hover:opacity-100"
                      aria-label="Delete task"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={clsx(
        "flex flex-col justify-between rounded-xl border border-line bg-panel p-3 text-left transition",
        onClick && "hover:border-accent",
      )}
    >
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted">
        <span className="text-accent">{icon}</span>
        {label}
      </div>
      <div className="mt-1.5 truncate text-[15px] font-semibold text-ink">{value}</div>
    </button>
  );
}
