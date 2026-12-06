import clsx from "clsx";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { errorMessage } from "@/lib/ipc";
import {
  useCreateProjectTask,
  useDeleteProjectTask,
  useProjectReadiness,
  useProjectTasks,
  useUpdateProjectTask,
} from "@/lib/queries";
import type { Project } from "@/lib/types";

const STANDARD_SUBMISSION_CHECKS: { category: string; title: string }[] = [
  {
    category: "Anonymization",
    title: "Double-blind check: remove author names, affiliations, self-identifying URLs & acknowledgments",
  },
  {
    category: "Formatting",
    title: "Verify venue page limit, margins, font size, and template compliance",
  },
  {
    category: "Figures & Tables",
    title: "Check all figures are high-res/vector, readable when printed, and referenced in text",
  },
  {
    category: "Ethics & Limits",
    title: "Include Limitations, Ethical / Broader Impact, and AI-usage disclosure if required by venue",
  },
  {
    category: "Reproducibility",
    title: "Verify hyperparameters, random seeds, dataset splits, and anonymized code/artifact link",
  },
  {
    category: "Proofreading",
    title: "Final pass on Abstract, Contributions, Notation consistency, and Appendix cross-refs",
  },
  {
    category: "Co-authors",
    title: "Confirm author order, ORCID/emails, funding grants, and final PDF approval from all co-authors",
  },
  {
    category: "Submission Portal",
    title: "Upload PDF + supplementary zip and verify rendered submission proof on OpenReview / HotCRP / CMT",
  },
];

export function ChecklistTab({
  project,
  onSwitchTab,
}: {
  project: Project;
  onSwitchTab: (tab: string) => void;
}) {
  const navigate = useNavigate();
  const { data: readiness, refetch, isFetching } = useProjectReadiness(project.id);
  const { data: items = [] } = useProjectTasks(project.id, "checklist");
  const createTask = useCreateProjectTask(project.id);
  const updateTask = useUpdateProjectTask(project.id);
  const deleteTask = useDeleteProjectTask(project.id);

  const [newTitle, setNewTitle] = useState("");
  const [newCategory, setNewCategory] = useState("Submission");
  const [seeding, setSeeding] = useState(false);

  async function seedStandard() {
    setSeeding(true);
    try {
      for (const item of STANDARD_SUBMISSION_CHECKS) {
        await createTask.mutateAsync({
          kind: "checklist",
          category: item.category,
          title: item.title,
        });
      }
      toast.success("Loaded standard scholarly submission checklist");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSeeding(false);
    }
  }

  function addCustom() {
    const t = newTitle.trim();
    if (!t) return;
    setNewTitle("");
    createTask.mutate(
      { kind: "checklist", category: newCategory, title: t },
      { onError: (e) => toast.error(errorMessage(e)) },
    );
  }

  const doneCount = items.filter((i) => i.done).length;
  const pct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-5 px-6 py-5">
        {/* Automated Manuscript Health Checks */}
        <section className="rounded-xl border border-line bg-panel">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div>
              <h2 className="text-[14px] font-semibold">Automated Manuscript Checks</h2>
              <p className="text-[12px] text-muted">
                Live offline verification of citations, cross-references, figures, snapshots, and AI
                score.
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => void refetch()} disabled={isFetching}>
              <RefreshCw size={12} className={isFetching ? "animate-spin" : ""} /> Re-check
            </Button>
          </div>
          <div className="divide-y divide-line/50">
            {(readiness?.checks ?? []).map((chk) => (
              <div key={chk.key} className="flex items-center gap-3 px-4 py-2.5 text-[12.5px]">
                {chk.status === "pass" ? (
                  <CheckCircle2 size={15} className="shrink-0 text-ok" />
                ) : chk.status === "warn" ? (
                  <AlertTriangle size={15} className="shrink-0 text-warn" />
                ) : (
                  <AlertCircle size={15} className="shrink-0 text-danger" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="font-medium text-ink">{chk.label}</div>
                  <div className="text-[11px] text-muted">{chk.detail}</div>
                </div>
                {chk.actionTab ? (
                  <Button size="sm" variant="ghost" onClick={() => onSwitchTab(chk.actionTab!)}>
                    Open
                  </Button>
                ) : chk.key === "ai_check" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => navigate(`/write/${project.id}?ai=1`)}
                  >
                    Inspect AI
                  </Button>
                ) : (
                  <Button size="sm" variant="ghost" onClick={() => navigate(`/write/${project.id}`)}>
                    Editor
                  </Button>
                )}
              </div>
            ))}
          </div>
        </section>

        {/* Interactive Submission Readiness Checklist */}
        <section className="rounded-xl border border-line bg-panel">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
            <div className="flex items-center gap-2">
              <ClipboardCheck size={15} className="text-accent" />
              <div>
                <h2 className="text-[14px] font-semibold">Submission Readiness Checklist</h2>
                <p className="text-[12px] text-muted">
                  Prevent desk rejections: anonymization, page limits, reproducibility, ethics &amp;
                  co-author sign-off.
                </p>
              </div>
            </div>
            {items.length > 0 && (
              <div className="text-right">
                <div className="text-[12px] font-semibold tabular-nums text-ink">
                  {doneCount} / {items.length} ({pct}%)
                </div>
                <div className="mt-1 h-1.5 w-32 overflow-hidden rounded-full bg-sunken">
                  <div
                    className="h-full rounded-full bg-accent transition-[width]"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2 border-b border-line/70 p-3">
            <Select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="h-8 w-36 text-[12px]"
            >
              <option value="Submission">Submission</option>
              <option value="Anonymization">Anonymization</option>
              <option value="Formatting">Formatting</option>
              <option value="Figures & Tables">Figures &amp; Tables</option>
              <option value="Reproducibility">Reproducibility</option>
              <option value="Ethics & Limits">Ethics &amp; Limits</option>
              <option value="Co-authors">Co-authors</option>
            </Select>
            <Input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addCustom()}
              placeholder="Add a custom readiness check…"
              className="flex-1 min-w-[220px]"
            />
            <Button size="sm" variant="primary" onClick={addCustom} disabled={!newTitle.trim()}>
              <Plus size={13} /> Add
            </Button>
          </div>

          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
              <p className="text-[13px] text-muted">
                Start with a battle-tested 8-point scholarly submission checklist or add your own
                venue-specific items.
              </p>
              <div className="mt-3">
                <Button size="sm" variant="primary" disabled={seeding} onClick={seedStandard}>
                  <Sparkles size={13} /> Load standard submission checklist (8 items)
                </Button>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-line/50">
              {items.map((item) => (
                <div
                  key={item.id}
                  className="group flex items-start gap-2.5 px-4 py-2.5 text-[12.5px] hover:bg-sunken/30"
                >
                  <button
                    type="button"
                    onClick={() =>
                      updateTask.mutate({
                        id: item.id,
                        title: item.title,
                        category: item.category,
                        done: !item.done,
                      })
                    }
                    className={clsx(
                      "mt-0.5 shrink-0",
                      item.done ? "text-ok" : "text-muted hover:text-accent",
                    )}
                    aria-label={item.done ? "Uncheck item" : "Check item"}
                  >
                    {item.done ? <Check size={15} /> : <Square size={15} />}
                  </button>
                  <div className="min-w-0 flex-1">
                    {item.category && (
                      <span className="mr-2 rounded bg-sunken px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        {item.category}
                      </span>
                    )}
                    <span className={clsx(item.done && "text-muted line-through")}>
                      {item.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteTask.mutate(item.id)}
                    className="shrink-0 rounded p-1 text-muted opacity-0 hover:text-danger group-hover:opacity-100"
                    aria-label="Delete checklist item"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
