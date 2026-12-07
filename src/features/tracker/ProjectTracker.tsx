import clsx from "clsx";
import {
  ArrowLeft,
  BookOpen,
  Camera,
  ChevronDown,
  ClipboardCheck,
  History,
  Lightbulb,
  MessageCircle,
  MessagesSquare,
  PenLine,
  ShieldCheck,
  StickyNote,
  Users,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { toast } from "@/components/toast";
import { SharePaperModal } from "@/features/collab/SharePaperModal";
import { SubmissionExporterModal } from "@/features/write/SubmissionExporterModal";
import { errorMessage } from "@/lib/ipc";
import { keys, useProject, useSetProjectStage, useUpdateProject } from "@/lib/queries";
import type { Project, Stage } from "@/lib/types";
import { BrainstormTab } from "./BrainstormTab";
import { ChecklistTab } from "./ChecklistTab";
import { DiscussionTab } from "./DiscussionTab";
import { NotesTab } from "./NotesTab";
import { RelatedPapersTab } from "./RelatedPapersTab";
import { Reviews } from "./Reviews";
import { Snapshots } from "./Snapshots";
import { Timeline } from "./Timeline";
import { STAGES, stageLabel } from "./stages";
import { DeadlineBadge, MOD, NotePopover, PopoverMenu, StageDot } from "./ui";

const TABS = [
  { key: "notes", label: "Notes", icon: StickyNote },
  { key: "brainstorm", label: "Brainstorm", icon: Lightbulb },
  { key: "discussion", label: "Discussion", icon: MessageCircle },
  { key: "papers", label: "Papers", icon: BookOpen },
  { key: "checklist", label: "Checklist", icon: ClipboardCheck },
  { key: "reviews", label: "Reviews", icon: MessagesSquare },
  { key: "timeline", label: "Timeline", icon: History },
  { key: "snapshots", label: "Snapshots", icon: Camera },
] as const;
type Tab = (typeof TABS)[number]["key"];

export default function ProjectTracker() {
  const id = Number(useParams().projectId);
  const { data: project, error } = useProject(id);
  const [params, setParams] = useSearchParams();
  const defaultTab: Tab =
    project && (project.stage === "under_review" || project.stage === "revise")
      ? "reviews"
      : "notes";
  const tab: Tab = (TABS.find((t) => t.key === params.get("tab"))?.key ?? defaultTab) as Tab;
  const setTab = (t: Tab) => setParams((p) => ({ ...Object.fromEntries(p), tab: t }), { replace: true });

  // ⌘1–⌘8 switch tabs.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const i = ["1", "2", "3", "4", "5", "6", "7", "8"].indexOf(e.key);
      if (i < 0) return;
      e.preventDefault();
      setTab(TABS[i].key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-muted">
        <div className="text-sm text-ink">This paper couldn't be loaded</div>
        <div className="text-[13px]">{errorMessage(error)}</div>
        <Link to="/tracker" className="text-[13px] text-accent hover:underline">
          Back to the tracker
        </Link>
      </div>
    );
  }
  if (!project) return null;

  return (
    <div className="flex h-full flex-col">
      <Header project={project} />
      <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-panel px-6" role="tablist">
        {TABS.map((t, i) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            title={`${t.label} (${MOD}${i + 1})`}
            className={clsx(
              "-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13px]",
              tab === t.key ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:text-ink",
            )}
          >
            <t.icon size={14} /> {t.label}
          </button>
        ))}
      </nav>
      <div className="min-h-0 flex-1">
        {tab === "notes" && <NotesTab project={project} onSwitchTab={(t) => setTab(t as Tab)} />}
        {tab === "brainstorm" && <BrainstormTab project={project} />}
        {tab === "discussion" && <DiscussionTab project={project} />}
        {tab === "papers" && <RelatedPapersTab project={project} />}
        {tab === "checklist" && <ChecklistTab project={project} onSwitchTab={(t) => setTab(t as Tab)} />}
        {tab === "timeline" && <Timeline project={project} />}
        {tab === "reviews" && <Reviews project={project} />}
        {tab === "snapshots" && <Snapshots project={project} />}
      </div>
    </div>
  );
}

function Header({ project }: { project: Project }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const update = useUpdateProject();
  const setStage = useSetProjectStage();
  const [title, setTitle] = useState(project.title);
  const [venue, setVenue] = useState(project.venue);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [stageMenu, setStageMenu] = useState<{ x: number; y: number } | null>(null);
  const [pendingStage, setPendingStage] = useState<{ stage: Stage; at: { x: number; y: number } } | null>(null);
  const stageBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => setTitle(project.title), [project.title]);
  useEffect(() => setVenue(project.venue), [project.venue]);

  const save = (patch: Partial<Pick<Project, "title" | "venue" | "deadline">>) => {
    const next = { ...project, ...patch };
    if (next.title === project.title && next.venue === project.venue && next.deadline === project.deadline) return;
    if (!next.title.trim()) {
      setTitle(project.title);
      return;
    }
    update.mutate(next, { onError: (e) => toast.error(errorMessage(e)) });
  };

  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
  };

  return (
    <header className="shrink-0 border-b border-line bg-panel px-6 pb-3 pt-4">
      <div className="flex items-start gap-3">
        <Link
          to="/tracker"
          className="mt-1 rounded p-1 text-muted hover:bg-sunken hover:text-ink"
          title="Back to the board"
        >
          <ArrowLeft size={16} />
        </Link>
        <div className="min-w-0 flex-1">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => save({ title: title.trim() })}
            onKeyDown={blurOnEnter}
            aria-label="Paper title"
            className="w-full rounded bg-transparent px-1 font-serif text-xl font-semibold outline-none hover:bg-sunken/60 focus:bg-sunken/60"
          />
          <div className="mt-1 flex flex-wrap items-center gap-2 px-1 text-[12px]">
            <button
              ref={stageBtn}
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setStageMenu({ x: r.left, y: r.bottom + 4 });
              }}
              className="flex h-7 items-center gap-1.5 rounded-md border border-line px-2 font-medium hover:bg-sunken"
              aria-label={`Stage: ${stageLabel(project.stage)}. Change stage`}
            >
              <StageDot stage={project.stage} />
              {stageLabel(project.stage)}
              <ChevronDown size={12} className="text-muted" />
            </button>
            <input
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              onBlur={() => save({ venue: venue.trim() })}
              onKeyDown={blurOnEnter}
              placeholder="Venue"
              aria-label="Venue"
              className="h-7 w-52 rounded-md border border-line bg-panel px-2 text-[12px] placeholder:text-muted/70 focus:border-accent focus:outline-none"
            />
            <label className="flex items-center gap-1.5 text-muted">
              Deadline
              <input
                type="date"
                value={project.deadline ?? ""}
                onChange={(e) => save({ deadline: e.target.value || null })}
                className="h-7 rounded-md border border-line bg-panel px-2 text-[12px] text-ink focus:border-accent focus:outline-none"
              />
            </label>
            <DeadlineBadge due={project.deadline} />
          </div>
        </div>
        <div className="mt-1 flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            title="Publish Private Paper, Invite Co-authors & Sync with GitHub"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-panel px-3 text-[13px] font-medium hover:bg-sunken"
          >
            <Users size={13} className={project.githubRepo ? "text-ok" : "text-accent"} />
            {project.githubRepo ? "Share · Sync" : "Share"}
          </button>
          <button
            type="button"
            onClick={() => setSubmitOpen(true)}
            title="Double-Blind Anonymizer, AI Pre-Check & Submission ZIP Exporter"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-panel px-3 text-[13px] font-medium hover:bg-sunken"
          >
            <ShieldCheck size={13} className="text-accent" /> Submit ZIP
          </button>
          <Link
            to={`/write/${project.id}`}
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-line bg-panel px-3 text-[13px] font-medium hover:bg-sunken"
          >
            <PenLine size={13} /> Open in editor
          </Link>
        </div>
      </div>

      <SharePaperModal
        open={shareOpen}
        project={project}
        onClose={() => setShareOpen(false)}
        onProjectUpdated={() => {
          qc.invalidateQueries({ queryKey: keys.project(project.id) });
          qc.invalidateQueries({ queryKey: keys.projects });
          qc.invalidateQueries({ queryKey: keys.snapshots(project.id) });
        }}
      />
      <SubmissionExporterModal
        open={submitOpen}
        projectId={project.id}
        projectSlug={project.slug}
        projectTitle={project.title}
        onClose={() => setSubmitOpen(false)}
        onJumpToFile={(file, line) => {
          setSubmitOpen(false);
          navigate(`/write/${project.id}?file=${encodeURIComponent(file)}&line=${line}`);
        }}
      />

      {stageMenu && (
        <PopoverMenu
          anchor={stageMenu}
          title="Stage"
          items={STAGES.map((s) => ({
            key: s,
            label: (
              <span className="flex items-center gap-2">
                <StageDot stage={s} /> {stageLabel(s)}
              </span>
            ),
            checked: project.stage === s,
          }))}
          onPick={(s) => {
            const at = stageMenu;
            setStageMenu(null);
            if (s !== project.stage) setPendingStage({ stage: s as Stage, at });
          }}
          onClose={() => setStageMenu(null)}
        />
      )}
      {pendingStage && (
        <NotePopover
          anchor={pendingStage.at}
          title={
            <>
              Move to <span className="text-accent">{stageLabel(pendingStage.stage)}</span>
            </>
          }
          onSave={(note) => {
            const stage = pendingStage.stage;
            setPendingStage(null);
            setStage.mutate(
              { id: project.id, stage, note },
              {
                onSuccess: () => toast.success(`Moved to ${stageLabel(stage)}`),
                onError: (e) => toast.error(errorMessage(e)),
              },
            );
            stageBtn.current?.focus();
          }}
          onCancel={() => {
            setPendingStage(null);
            stageBtn.current?.focus();
          }}
        />
      )}
    </header>
  );
}
