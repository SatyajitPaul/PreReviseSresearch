import clsx from "clsx";
import {
  ArrowDown,
  ArrowUp,
  ClipboardPaste,
  FileSignature,
  FileText,
  GripVertical,
  Link2,
  MessagesSquare,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, EmptyState, Input, Kbd, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { errorMessage } from "@/lib/ipc";
import {
  useCreateReviewRound,
  useDeleteReviewComment,
  useDeleteReviewRound,
  useProjectFiles,
  useReorderReviewComments,
  useReviewComments,
  useReviewRounds,
  useUpdateReviewComment,
  useUpdateReviewRound,
  useAddReviewComments,
} from "@/lib/queries";
import type { RoundPatch } from "@/lib/queries";
import type { CommentStatus, Project, ReviewComment, ReviewRound } from "@/lib/types";
import { formatPlainDate } from "./dates";
import { pendingFlushes } from "./autosave";
import { PasteReviewsDialog } from "./PasteReviewsDialog";
import { DeadlineBadge, MOD, Progress } from "./ui";

// pdf.js only loads when a letter is actually previewed.
const LetterDialog = lazy(() => import("./LetterDialog"));

const DECISIONS = ["Minor revision", "Major revision", "Accept", "Reject", "Reject and resubmit"];
const STATUSES: { key: CommentStatus; label: string; on: string }[] = [
  { key: "open", label: "Open", on: "bg-panel text-ink shadow-sm" },
  { key: "addressed", label: "Addressed", on: "bg-ok/15 text-ok shadow-sm" },
  { key: "rebutted", label: "Rebutted", on: "bg-warn/15 text-warn shadow-sm" },
];
const AUTOSAVE_MS = 800;


const isTextField = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);

export function Reviews({ project }: { project: Project }) {
  const { data: rounds = [], isLoading } = useReviewRounds(project.id);
  const create = useCreateReviewRound(project.id);
  const [selected, setSelected] = useState<number | null>(null);

  // Default to the latest round; fall back when the selected one is deleted.
  const round = rounds.find((r) => r.id === selected) ?? rounds[rounds.length - 1] ?? null;

  const newRound = () =>
    create.mutate(
      { receivedAt: new Date().toLocaleDateString("en-CA") },
      {
        onSuccess: (r) => setSelected(r.id),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );

  if (!isLoading && rounds.length === 0) {
    return (
      <EmptyState icon={<MessagesSquare size={28} />} title="No reviews yet">
        When the reviews arrive, start a round and paste them in. They're split into separate
        comments you can answer one by one, then turned into a response letter.
        <div className="mt-4">
          <Button variant="primary" onClick={newRound} disabled={create.isPending}>
            <Plus size={14} /> Start round 1
          </Button>
        </div>
      </EmptyState>
    );
  }

  return (
    <div className="flex h-full">
      <aside className="flex w-52 shrink-0 flex-col border-r border-line bg-sunken/60">
        <div className="flex items-center justify-between px-3 pb-1 pt-3">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted">Rounds</span>
          <Button size="sm" variant="ghost" onClick={newRound} disabled={create.isPending} title="New round">
            <Plus size={13} /> New
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {[...rounds].reverse().map((r) => (
            <button
              key={r.id}
              onClick={() => setSelected(r.id)}
              className={clsx(
                "mb-1 w-full rounded-lg px-3 py-2 text-left",
                round?.id === r.id ? "bg-panel shadow-sm" : "hover:bg-panel/60",
              )}
            >
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium">Round {r.roundNo}</span>
                <span className="text-[11px] tabular-nums text-muted">
                  {r.addressed}/{r.total}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-muted">
                {r.decision || (r.receivedAt ? `Received ${formatPlainDate(r.receivedAt)}` : "No date")}
              </div>
              <Progress value={r.addressed} total={r.total} className="mt-1.5" />
            </button>
          ))}
        </div>
      </aside>
      <div className="min-w-0 flex-1">{round && <RoundPanel key={round.id} project={project} round={round} />}</div>
    </div>
  );
}

function RoundPanel({ project, round }: { project: Project; round: ReviewRound }) {
  const { data: comments = [], isLoading } = useReviewComments(round.id);
  const updateRound = useUpdateReviewRound(project.id);
  const deleteRound = useDeleteReviewRound(project.id);
  const reorder = useReorderReviewComments(round.id);
  const add = useAddReviewComments(project.id, round.id);
  const [decision, setDecision] = useState(round.decision);
  const [pasting, setPasting] = useState(false);
  const [letter, setLetter] = useState(false);
  const [filter, setFilter] = useState<CommentStatus | "all">("all");

  useEffect(() => setDecision(round.decision), [round.decision]);

  // Serialised and built from the latest cached round (see useUpdateReviewRound).
  const saveRound = (patch: RoundPatch) =>
    void updateRound(round.id, patch).catch((e) => toast.error(errorMessage(e)));

  const removeRound = () => {
    if (
      !window.confirm(
        `Delete round ${round.roundNo} and its ${round.total} comment${round.total === 1 ? "" : "s"}? This cannot be undone.`,
      )
    )
      return;
    deleteRound.mutate(round.id, { onError: (e) => toast.error(errorMessage(e)) });
  };

  const addBlank = () =>
    add.mutate([{ reviewer: comments[comments.length - 1]?.reviewer ?? "", text: "" }], {
      onError: (e) => toast.error(errorMessage(e)),
    });

  // ⌘⇧V paste reviews, ⌘⇧L response letter.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || !e.shiftKey || isTextField(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === "v") {
        e.preventDefault();
        setPasting(true);
      } else if (k === "l") {
        e.preventDefault();
        setLetter(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Number comments per reviewer, the way the letter does.
  const numbering = useMemo(() => {
    const per = new Map<string, number>();
    const m = new Map<number, number>();
    for (const c of comments) {
      const k = (per.get(c.reviewer) ?? 0) + 1;
      per.set(c.reviewer, k);
      m.set(c.id, k);
    }
    return m;
  }, [comments]);

  const visible = filter === "all" ? comments : comments.filter((c) => c.status === filter);
  const canReorder = filter === "all";

  const reorderRef = useRef(reorder);
  reorderRef.current = reorder;
  const move = useCallback(
    (from: number, to: number) => {
      if (from === to || to < 0 || to >= comments.length) return;
      const ids = comments.map((c) => c.id);
      const [id] = ids.splice(from, 1);
      ids.splice(to, 0, id);
      reorderRef.current.mutate(ids, { onError: (e) => toast.error(errorMessage(e)) });
    },
    [comments],
  );

  // ---------- pointer drag reorder (grip handle) ----------
  const listRef = useRef<HTMLDivElement>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);

  const onGripDown = useCallback(
    (e: React.PointerEvent<HTMLElement>, index: number, id: number) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const el = e.currentTarget;
      el.setPointerCapture(e.pointerId);
      setDraggingId(id);
      let target: number | null = null;
      const onMove = (ev: PointerEvent) => {
        const cards = listRef.current?.querySelectorAll<HTMLElement>("[data-cid]");
        if (!cards) return;
        let t = cards.length;
        for (let i = 0; i < cards.length; i++) {
          const r = cards[i].getBoundingClientRect();
          if (ev.clientY < r.top + r.height / 2) {
            t = i;
            break;
          }
        }
        target = t;
        setDropAt(t);
      };
      const finish = (commit: boolean) => {
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", onUp);
        el.removeEventListener("pointercancel", onCancel);
        setDropAt(null);
        setDraggingId(null);
        if (commit && target != null) move(index, target > index ? target - 1 : target);
      };
      const onUp = () => finish(true);
      const onCancel = () => finish(false);
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onUp);
      el.addEventListener("pointercancel", onCancel);
    },
    [move],
  );

  const counts = useMemo(() => {
    const c = { open: 0, addressed: 0, rebutted: 0 };
    for (const x of comments) c[x.status]++;
    return c;
  }, [comments]);
  const addressed = comments.length - counts.open;

  return (
    <div className="flex h-full flex-col">
      <div className="shrink-0 border-b border-line px-6 py-3">
        <div className="flex flex-wrap items-end gap-3">
          <h2 className="mr-2 self-center font-serif text-lg font-semibold">Round {round.roundNo}</h2>
          <DateField label="Received" value={round.receivedAt} onChange={(v) => saveRound({ receivedAt: v })} />
          <DateField label="Response due" value={round.dueAt} onChange={(v) => saveRound({ dueAt: v })} />
          <label className="block">
            <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted">Decision</span>
            <Input
              list="prr-decisions"
              value={decision}
              onChange={(e) => setDecision(e.target.value)}
              onBlur={() => decision !== round.decision && saveRound({ decision: decision.trim() })}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              placeholder="e.g. Major revision"
              className="h-7 w-44 text-[12px]"
            />
            <datalist id="prr-decisions">
              {DECISIONS.map((d) => (
                <option key={d} value={d} />
              ))}
            </datalist>
          </label>
          {round.dueAt && !round.decision && <DeadlineBadge due={round.dueAt} className="mb-1" />}
          <div className="flex-1" />
          <Button size="sm" variant="ghost" onClick={removeRound} title="Delete this round" aria-label="Delete round">
            <Trash2 size={13} />
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <div className="flex min-w-48 items-center gap-2">
            <Progress value={addressed} total={comments.length} className="w-32" />
            <span className="text-[12px] tabular-nums text-muted">
              {addressed} of {comments.length} addressed
            </span>
          </div>
          <div className="flex rounded-md bg-sunken p-0.5 text-[12px]" role="radiogroup" aria-label="Filter comments">
            {(
              [
                ["all", `All ${comments.length}`],
                ["open", `Open ${counts.open}`],
                ["addressed", `Addressed ${counts.addressed}`],
                ["rebutted", `Rebutted ${counts.rebutted}`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                role="radio"
                aria-checked={filter === k}
                onClick={() => setFilter(k)}
                className={clsx(
                  "rounded px-2 py-0.5",
                  filter === k ? "bg-panel font-medium shadow-sm" : "text-muted hover:text-ink",
                )}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex-1" />
          <Button size="sm" onClick={addBlank} disabled={add.isPending}>
            <Plus size={13} /> Comment
          </Button>
          <Button size="sm" onClick={() => setPasting(true)} title={`Paste reviews (${MOD}⇧V)`}>
            <ClipboardPaste size={13} /> Paste reviews
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => setLetter(true)}
            disabled={comments.length === 0}
            title={`Generate the response letter (${MOD}⇧L)`}
          >
            <FileSignature size={13} /> Response letter
          </Button>
        </div>
      </div>

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
        {!isLoading && comments.length === 0 ? (
          <EmptyState icon={<ClipboardPaste size={28} />} title="Paste the reviews to get started">
            Copy the decision email or the reviewer report and paste it here. Numbered points
            ("1.", "R1.2", "Comment 3:") become separate comments, grouped by reviewer.
            <div className="mt-4">
              <Button variant="primary" onClick={() => setPasting(true)}>
                <ClipboardPaste size={14} /> Paste reviews
              </Button>
            </div>
            <div className="mt-3 text-[11px]">
              <Kbd>{MOD}⇧V</Kbd>
            </div>
          </EmptyState>
        ) : visible.length === 0 ? (
          <div className="py-10 text-center text-[13px] text-muted">No {filter} comments.</div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-3">
            {visible.map((c) => {
              const index = comments.indexOf(c);
              return (
                <div key={c.id} data-cid={c.id} className="relative">
                  {dropAt === index && <DropLine top />}
                  <CommentCard
                    project={project}
                    comment={c}
                    number={numbering.get(c.id) ?? 0}
                    index={index}
                    count={comments.length}
                    canReorder={canReorder}
                    dragging={draggingId === c.id}
                    onMove={move}
                    onGripDown={onGripDown}
                  />
                  {dropAt === comments.length && index === comments.length - 1 && <DropLine />}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <PasteReviewsDialog
        open={pasting}
        onClose={() => setPasting(false)}
        projectId={project.id}
        round={round}
        defaultReviewer={comments[comments.length - 1]?.reviewer ?? ""}
      />
      {letter && (
        <Suspense fallback={null}>
          <LetterDialog project={project} round={round} onClose={() => setLetter(false)} />
        </Suspense>
      )}
    </div>
  );
}

function DropLine({ top }: { top?: boolean }) {
  return (
    <div
      className={clsx("absolute inset-x-0 z-10 h-0.5 rounded bg-accent", top ? "-top-2" : "-bottom-2")}
      aria-hidden
    />
  );
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string | null;
  onChange: (v: string | null) => void;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-muted">{label}</span>
      <input
        type="date"
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
        className="h-7 rounded-md border border-line bg-panel px-2 text-[12px] focus:border-accent focus:outline-none"
      />
    </label>
  );
}

const CommentCard = memo(function CommentCard({
  project,
  comment,
  number,
  index,
  count,
  canReorder,
  dragging,
  onMove,
  onGripDown,
}: {
  project: Project;
  comment: ReviewComment;
  number: number;
  index: number;
  count: number;
  canReorder: boolean;
  dragging: boolean;
  onMove: (from: number, to: number) => void;
  onGripDown: (e: React.PointerEvent<HTMLElement>, index: number, id: number) => void;
}) {
  const update = useUpdateReviewComment(project.id, comment.roundId);
  const del = useDeleteReviewComment(project.id, comment.roundId);
  const navigate = useNavigate();
  const [response, setResponse] = useState(comment.response);
  const [reviewer, setReviewer] = useState(comment.reviewer);
  const [editingText, setEditingText] = useState(comment.text === "");
  const [text, setText] = useState(comment.text);
  const [linking, setLinking] = useState(false);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved">("idle");

  // Latest server copy + local edits, so every save sends the full row.
  const latest = useRef(comment);
  latest.current = comment;
  const responseRef = useRef(response);
  responseRef.current = response;
  const timer = useRef<number | null>(null);
  const escaped = useRef(false);
  const textRef = useRef(text);
  textRef.current = text;
  const delRef = useRef(del);
  delRef.current = del;

  /** A blank comment ("+ Comment") that's still empty when editing ends is removed. */
  const dropped = useRef(false);
  const dropIfBlank = useCallback(() => {
    if (dropped.current) return true;
    if (latest.current.text === "" && !textRef.current.trim()) {
      dropped.current = true;
      delRef.current.mutate(latest.current.id, { onError: (e) => toast.error(errorMessage(e)) });
      return true;
    }
    return false;
  }, []);

  // Also when the card closes mid-edit (navigation, filter). The deferred check copes with
  // StrictMode's mount, unmount, mount sequence without deleting.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      setTimeout(() => {
        if (!mounted.current) dropIfBlank();
      }, 0);
    };
  }, [dropIfBlank]);

  useEffect(() => setReviewer(comment.reviewer), [comment.reviewer]);
  useEffect(() => {
    if (!editingText) setText(comment.text);
  }, [comment.text, editingText]);

  // Mutation objects change identity every render; keep callbacks stable via a ref.
  const updateRef = useRef(update);
  updateRef.current = update;

  /** Resolves true when saved; errors are toasted. */
  const save = useCallback(
    (patch: Partial<ReviewComment>): Promise<boolean> => {
      const c = latest.current;
      return updateRef.current
        .mutateAsync(
        {
          id: c.id,
          reviewer: c.reviewer,
          text: c.text,
          status: c.status,
          response: responseRef.current,
          linkedFile: c.linkedFile,
          linkedLine: c.linkedLine,
          ...patch,
        },
        { onError: (e) => toast.error(errorMessage(e)) },
        )
        .then(
          () => true,
          () => false,
        );
    },
    [],
  );

  const flush = useCallback(async () => {
    if (timer.current == null) return;
    clearTimeout(timer.current);
    timer.current = null;
    pendingFlushes.delete(flush);
    setSaved("saving");
    setSaved((await save({ response: responseRef.current })) ? "saved" : "idle");
  }, [save]);

  const onResponse = (v: string) => {
    setResponse(v);
    setSaved("idle");
    if (timer.current != null) clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), AUTOSAVE_MS);
    pendingFlushes.add(flush);
  };

  // Never lose a pending response when the card unmounts (tab switch, filter, navigation).
  useEffect(
    () => () => {
      void flush();
    },
    [flush],
  );

  const openSource = () => {
    if (!comment.linkedFile) return;
    const q = new URLSearchParams({ file: comment.linkedFile });
    if (comment.linkedLine) q.set("line", String(comment.linkedLine));
    navigate(`/write/${project.id}?${q}`);
  };

  const remove = () => {
    if (!window.confirm("Delete this comment and its response?")) return;
    del.mutate(comment.id, { onError: (e) => toast.error(errorMessage(e)) });
  };

  const reviewerLabel = comment.reviewer || "General";

  return (
    <article
      tabIndex={-1}
      onKeyDown={(e) => {
        if (!canReorder || !e.altKey || isTextField(e.target)) return;
        if (e.key === "ArrowUp") {
          e.preventDefault();
          onMove(index, index - 1);
        } else if (e.key === "ArrowDown") {
          e.preventDefault();
          onMove(index, index + 1);
        }
      }}
      className={clsx(
        "group rounded-xl border bg-panel transition-opacity",
        comment.status === "open" ? "border-line" : "border-line/70",
        dragging && "opacity-40",
      )}
    >
      <div className="flex items-center gap-2 border-b border-line/70 px-3 py-2">
        {canReorder && (
          <button
            className="cursor-grab touch-none rounded p-0.5 text-muted/60 hover:text-ink active:cursor-grabbing"
            onPointerDown={(e) => onGripDown(e, index, comment.id)}
            aria-label="Drag to reorder"
            title="Drag to reorder (⌥↑ / ⌥↓)"
            tabIndex={-1}
          >
            <GripVertical size={14} />
          </button>
        )}
        <input
          value={reviewer}
          onChange={(e) => setReviewer(e.target.value)}
          onBlur={() => reviewer.trim() !== comment.reviewer && void save({ reviewer: reviewer.trim() })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          placeholder="General"
          aria-label="Reviewer"
          title="Reviewer (groups comments in the letter)"
          className="w-28 rounded bg-transparent px-1 text-[12px] font-semibold outline-none placeholder:text-muted hover:bg-sunken focus:bg-sunken"
        />
        <span className="text-[12px] text-muted">
          Comment {number}
          <span className="sr-only"> of {reviewerLabel}</span>
        </span>
        <div className="flex-1" />
        <div className="flex rounded-md bg-sunken p-0.5 text-[11px]" role="radiogroup" aria-label="Status">
          {STATUSES.map((s) => (
            <button
              key={s.key}
              role="radio"
              aria-checked={comment.status === s.key}
              onClick={() => comment.status !== s.key && void save({ status: s.key })}
              className={clsx(
                "rounded px-2 py-0.5 font-medium",
                comment.status === s.key ? s.on : "text-muted hover:text-ink",
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
        {canReorder && (
          <div className="flex opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <IconBtn label="Move up" disabled={index === 0} onClick={() => onMove(index, index - 1)}>
              <ArrowUp size={13} />
            </IconBtn>
            <IconBtn label="Move down" disabled={index === count - 1} onClick={() => onMove(index, index + 1)}>
              <ArrowDown size={13} />
            </IconBtn>
          </div>
        )}
        <IconBtn label="Delete comment" onClick={remove} danger>
          <Trash2 size={13} />
        </IconBtn>
      </div>

      <div className="px-4 pt-3">
        {editingText ? (
          <div>
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  // The textarea unmounts and may still fire blur: don't save from there.
                  escaped.current = true;
                  setText(comment.text);
                  setEditingText(false);
                  dropIfBlank();
                } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.currentTarget.blur();
                }
              }}
              onFocus={() => {
                escaped.current = false;
              }}
              onBlur={() => {
                if (escaped.current) return;
                setEditingText(false);
                if (dropIfBlank()) return;
                if (text.trim() !== comment.text) void save({ text: text.trim() });
              }}
              rows={Math.min(12, Math.max(3, text.split("\n").length + 1))}
              placeholder="The reviewer's comment"
              className="w-full resize-y rounded-md border border-accent bg-panel px-2 py-1.5 text-[13px] leading-relaxed outline-none"
            />
          </div>
        ) : (
          <div className="group/text relative">
            <p
              className="whitespace-pre-wrap border-l-2 border-line pl-3 font-serif text-[14px] leading-relaxed text-ink/90 select-text"
              onDoubleClick={() => setEditingText(true)}
            >
              {comment.text || <span className="text-muted">Empty comment</span>}
            </p>
            <button
              className="absolute -right-1 top-0 rounded p-1 text-muted opacity-0 hover:bg-sunken hover:text-ink focus:opacity-100 group-hover/text:opacity-100"
              onClick={() => setEditingText(true)}
              aria-label="Edit comment text"
              title="Edit the comment text"
            >
              <Pencil size={12} />
            </button>
          </div>
        )}
      </div>

      <div className="px-4 pb-3 pt-3">
        <div className="mb-1 flex items-center gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wide text-muted">Response</span>
          <span className="text-[11px] text-muted/80">Responses are LaTeX</span>
          <div className="flex-1" />
          <span className="text-[11px] text-muted" aria-live="polite">
            {saved === "saving" ? "Saving…" : saved === "saved" ? "Saved" : ""}
          </span>
        </div>
        <textarea
          value={response}
          onChange={(e) => onResponse(e.target.value)}
          onBlur={() => void flush()}
          rows={Math.min(14, Math.max(3, response.split("\n").length + 1))}
          placeholder="We thank the reviewer… We have revised Section~3 to …"
          spellCheck
          className="w-full resize-y rounded-md border border-line bg-sunken/40 px-2.5 py-2 font-mono text-[12.5px] leading-relaxed placeholder:font-sans placeholder:text-muted/70 focus:border-accent focus:bg-panel focus:outline-none"
        />
        <div className="mt-2 flex items-center gap-2">
          {comment.linkedFile ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft text-[12px] text-accent">
              <button
                onDoubleClick={openSource}
                onKeyDown={(e) => e.key === "Enter" && openSource()}
                className="inline-flex items-center gap-1 py-0.5 pl-2 font-mono"
                title="Double-click (or Enter) to open in the editor"
              >
                <FileText size={12} />
                {comment.linkedFile}
                {comment.linkedLine ? `:${comment.linkedLine}` : ""}
              </button>
              <button
                onClick={() => setLinking(true)}
                className="rounded p-0.5 pr-1.5 opacity-70 hover:opacity-100"
                aria-label="Change the source link"
                title="Change link"
              >
                <Pencil size={11} />
              </button>
            </span>
          ) : (
            <button
              onClick={() => setLinking(true)}
              className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] text-muted hover:bg-sunken hover:text-ink"
            >
              <Link2 size={12} /> Link to source
            </button>
          )}
        </div>
        {linking && (
          <LinkEditor
            projectId={project.id}
            file={comment.linkedFile}
            line={comment.linkedLine}
            onClose={() => setLinking(false)}
            onSave={(linkedFile, linkedLine) => {
              setLinking(false);
              void save({ linkedFile, linkedLine });
            }}
          />
        )}
      </div>
    </article>
  );
});

function IconBtn({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={clsx(
        "rounded p-1 text-muted hover:bg-sunken disabled:opacity-30",
        danger ? "hover:text-danger" : "hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function LinkEditor({
  projectId,
  file,
  line,
  onSave,
  onClose,
}: {
  projectId: number;
  file: string | null;
  line: number | null;
  onSave: (file: string | null, line: number | null) => void;
  onClose: () => void;
}) {
  const { data: files = [] } = useProjectFiles(projectId);
  const tex = useMemo(
    () => files.filter((f) => !f.isDir && f.path.endsWith(".tex") && !f.path.startsWith("reviews/")).map((f) => f.path),
    [files],
  );
  const [path, setPath] = useState(file ?? "");
  const [ln, setLn] = useState(line ? String(line) : "");
  useEffect(() => {
    if (!path && tex.length) setPath(tex[0]);
  }, [tex, path]);

  const submit = () => {
    if (!path) return;
    const n = Number(ln);
    onSave(path, Number.isInteger(n) && n > 0 ? n : null);
  };

  return (
    <div
      className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-line bg-sunken/50 p-2"
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        // Only from the fields: Enter on "Remove link" / Cancel must keep its own action.
        const t = e.target as HTMLElement;
        if (e.key === "Enter" && (t.tagName === "SELECT" || t.tagName === "INPUT")) {
          e.preventDefault();
          submit();
        }
      }}
    >
      <Select value={path} onChange={(e) => setPath(e.target.value)} className="h-7 w-56 text-[12px]" aria-label="File">
        {tex.length === 0 && <option value="">No .tex files</option>}
        {tex.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </Select>
      <Input
        type="number"
        min={1}
        value={ln}
        onChange={(e) => setLn(e.target.value)}
        placeholder="Line"
        aria-label="Line"
        className="h-7 w-20 text-[12px]"
        autoFocus
      />
      <Button size="sm" variant="primary" onClick={submit} disabled={!path}>
        Link
      </Button>
      {file && (
        <Button size="sm" variant="ghost" onClick={() => onSave(null, null)}>
          Remove link
        </Button>
      )}
      <div className="flex-1" />
      <button onClick={onClose} className="rounded p-1 text-muted hover:text-ink" aria-label="Cancel">
        <X size={13} />
      </button>
    </div>
  );
}
