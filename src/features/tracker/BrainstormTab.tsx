import clsx from "clsx";
import {
  AlertTriangle,
  Compass,
  Copy,
  FlaskConical,
  HelpCircle,
  Lightbulb,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { Button, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { writeText } from "@/features/library/clipboard";
import { errorMessage } from "@/lib/ipc";
import {
  useBrainstormItems,
  useCreateBrainstormItem,
  useDeleteBrainstormItem,
  useUpdateBrainstormItem,
} from "@/lib/queries";
import type { BrainstormItem, BrainstormSection, BrainstormStatus, Project } from "@/lib/types";

const SECTIONS: {
  key: BrainstormSection;
  label: string;
  hint: string;
  icon: typeof HelpCircle;
}[] = [
  {
    key: "rq",
    label: "Research Questions",
    hint: "Core questions this paper answers",
    icon: HelpCircle,
  },
  {
    key: "hypothesis",
    label: "Hypotheses",
    hint: "Testable predictions or claims",
    icon: Lightbulb,
  },
  {
    key: "contribution",
    label: "Key Contributions",
    hint: "Bullet claims for Intro & Abstract",
    icon: Sparkles,
  },
  {
    key: "gap",
    label: "Research Gap",
    hint: "What prior work misses & how we differ",
    icon: Compass,
  },
  {
    key: "experiment",
    label: "Experiments & Methods",
    hint: "Ablations, baselines, evaluation ideas",
    icon: FlaskConical,
  },
  {
    key: "risk",
    label: "Risks & Reviewer Objections",
    hint: "Anticipate Reviewer 2 critiques early",
    icon: AlertTriangle,
  },
];

const STATUS_STYLE: Record<BrainstormStatus, string> = {
  idea: "bg-sunken text-muted",
  active: "bg-accent-soft text-accent",
  validated: "bg-ok/15 text-ok",
  dropped: "bg-danger/15 text-danger line-through",
};

export function brainstormToLatexOutline(projectTitle: string, items: BrainstormItem[]): string {
  const bySec = (s: BrainstormSection) => items.filter((i) => i.section === s && i.status !== "dropped");
  const lines: string[] = [`% Brainstorm outline for: ${projectTitle}`, ""];
  const rqs = bySec("rq");
  const contribs = bySec("contribution");
  const gaps = bySec("gap");
  const exps = bySec("experiment");
  const risks = bySec("risk");

  lines.push("\\section{Introduction}");
  if (gaps.length) {
    lines.push("% Research gaps:");
    for (const g of gaps) lines.push(`% - ${g.title}${g.body ? `: ${g.body}` : ""}`);
  }
  if (rqs.length) {
    lines.push("% Research questions:");
    for (const r of rqs) lines.push(`% - ${r.title}`);
  }
  if (contribs.length) {
    lines.push("Our main contributions are:");
    lines.push("\\begin{itemize}");
    for (const c of contribs) {
      lines.push(`  \\item \\textbf{${c.title}.}${c.body ? ` ${c.body}` : ""}`);
    }
    lines.push("\\end{itemize}");
  }
  lines.push("");
  lines.push("\\section{Experiments}");
  for (const e of exps) {
    lines.push(`% [${e.status}] ${e.title}${e.body ? ` — ${e.body}` : ""}`);
  }
  if (risks.length) {
    lines.push("");
    lines.push("\\section{Limitations}");
    for (const r of risks) lines.push(`% Address: ${r.title}${r.body ? ` (${r.body})` : ""}`);
  }
  return lines.join("\n") + "\n";
}

export function BrainstormTab({ project }: { project: Project }) {
  const { data: items = [] } = useBrainstormItems(project.id);
  const create = useCreateBrainstormItem(project.id);
  const update = useUpdateBrainstormItem(project.id);
  const remove = useDeleteBrainstormItem(project.id);

  const [addingSec, setAddingSec] = useState<BrainstormSection | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [status, setStatus] = useState<BrainstormStatus>("idea");

  function submitAdd(sec: BrainstormSection) {
    if (!title.trim()) return;
    create.mutate(
      { section: sec, title: title.trim(), body: body.trim(), status },
      {
        onSuccess: () => {
          setTitle("");
          setBody("");
          setStatus("idea");
          setAddingSec(null);
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-6 py-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold">Research Brainstorm Canvas</h2>
            <p className="text-[12px] text-muted">
              Shape your research questions, contributions, experiments, and anticipated reviewer
              objections before drafting.
            </p>
          </div>
          <Button
            size="sm"
            onClick={() => {
              const tex = brainstormToLatexOutline(project.title, items);
              void writeText(tex).then(() => toast.success("Copied LaTeX outline to clipboard"));
            }}
            disabled={items.length === 0}
          >
            <Copy size={13} /> Copy as LaTeX outline
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {SECTIONS.map((sec) => {
            const Icon = sec.icon;
            const list = items.filter((i) => i.section === sec.key);
            const isAdding = addingSec === sec.key;

            return (
              <section
                key={sec.key}
                className="flex flex-col rounded-xl border border-line bg-panel"
              >
                <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-2.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[13px] font-semibold">
                      <Icon size={14} className="text-accent" />
                      <span>{sec.label}</span>
                      <span className="text-[11px] font-normal text-muted">({list.length})</span>
                    </div>
                    <div className="text-[11px] text-muted">{sec.hint}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAddingSec(isAdding ? null : sec.key);
                      setTitle("");
                      setBody("");
                      setStatus("idea");
                    }}
                  >
                    <Plus size={13} /> Add
                  </Button>
                </div>

                {isAdding && (
                  <div className="space-y-2 border-b border-line bg-sunken/40 p-3">
                    <Input
                      autoFocus
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && submitAdd(sec.key)}
                      placeholder={`Add ${sec.label.toLowerCase()}…`}
                    />
                    <textarea
                      value={body}
                      onChange={(e) => setBody(e.target.value)}
                      rows={2}
                      placeholder="Supporting notes, evidence, or sub-details (optional)"
                      className="w-full rounded-md border border-line bg-panel px-2.5 py-1.5 text-[12px] text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <Select
                        value={status}
                        onChange={(e) => setStatus(e.target.value as BrainstormStatus)}
                        className="h-7 w-32 text-[11px]"
                      >
                        <option value="idea">Idea</option>
                        <option value="active">Active</option>
                        <option value="validated">Validated</option>
                        <option value="dropped">Dropped</option>
                      </Select>
                      <div className="flex gap-1.5">
                        <Button size="sm" variant="ghost" onClick={() => setAddingSec(null)}>
                          Cancel
                        </Button>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!title.trim() || create.isPending}
                          onClick={() => submitAdd(sec.key)}
                        >
                          Save
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-line/50">
                  {list.length === 0 && !isAdding ? (
                    <div className="px-3.5 py-4 text-[12px] text-muted">Nothing here yet.</div>
                  ) : (
                    list.map((it) => (
                      <div key={it.id} className="group px-3.5 py-2.5 hover:bg-sunken/30">
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <div
                              className={clsx(
                                "text-[13px] font-medium",
                                it.status === "dropped" && "text-muted line-through",
                              )}
                            >
                              {it.title}
                            </div>
                            {it.body && (
                              <p className="mt-1 whitespace-pre-wrap text-[12px] leading-relaxed text-muted">
                                {it.body}
                              </p>
                            )}
                          </div>
                          <select
                            value={it.status}
                            onChange={(e) =>
                              update.mutate({
                                id: it.id,
                                section: it.section,
                                title: it.title,
                                body: it.body,
                                status: e.target.value as BrainstormStatus,
                              })
                            }
                            aria-label="Status"
                            className={clsx(
                              "h-6 rounded border-0 px-1.5 text-[10px] font-medium capitalize outline-none",
                              STATUS_STYLE[it.status],
                            )}
                          >
                            <option value="idea">idea</option>
                            <option value="active">active</option>
                            <option value="validated">validated</option>
                            <option value="dropped">dropped</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => remove.mutate(it.id)}
                            className="mt-0.5 rounded p-1 text-muted opacity-0 hover:text-danger group-hover:opacity-100"
                            aria-label="Delete brainstorm item"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
