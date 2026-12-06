import clsx from "clsx";
import { ArrowLeft, Combine, Loader2, Scissors, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Dialog, Kbd, Textarea } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { useAddReviewComments } from "@/lib/queries";
import type { CommentDraft, ReviewRound } from "@/lib/types";
import { MOD } from "./ui";

type Draft = CommentDraft & { key: number };
let nextKey = 1;
const withKey = (d: CommentDraft): Draft => ({ ...d, key: nextKey++ });

/** Paste → split on the backend → edit the split (merge, split at cursor, delete, reviewer) → add. */
export function PasteReviewsDialog({
  open,
  onClose,
  projectId,
  round,
  defaultReviewer,
}: {
  open: boolean;
  onClose: () => void;
  projectId: number;
  round: ReviewRound;
  defaultReviewer: string;
}) {
  const add = useAddReviewComments(projectId, round.id);
  const [raw, setRaw] = useState("");
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [splitting, setSplitting] = useState(false);
  /** Last caret position per draft, for "split at cursor". */
  const carets = useRef(new Map<number, number>());

  useEffect(() => {
    if (!open) {
      setRaw("");
      setDrafts(null);
      carets.current.clear();
    }
  }, [open]);

  async function split() {
    if (!raw.trim()) return;
    setSplitting(true);
    try {
      const out = await api.splitReviewText(raw);
      setDrafts(
        (out.length ? out : [{ reviewer: "", text: raw.trim() }]).map((d) =>
          withKey({ ...d, reviewer: d.reviewer || defaultReviewer }),
        ),
      );
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSplitting(false);
    }
  }

  const patch = (i: number, p: Partial<CommentDraft>) =>
    setDrafts((ds) => ds && ds.map((d, j) => (j === i ? { ...d, ...p } : d)));

  const mergeNext = (i: number) =>
    setDrafts((ds) => {
      if (!ds || i >= ds.length - 1) return ds;
      const merged = { ...ds[i], text: `${ds[i].text.trimEnd()}\n\n${ds[i + 1].text.trimStart()}` };
      return [...ds.slice(0, i), merged, ...ds.slice(i + 2)];
    });

  const splitAt = (i: number) =>
    setDrafts((ds) => {
      if (!ds) return ds;
      const d = ds[i];
      const at = carets.current.get(d.key) ?? -1;
      const a = d.text.slice(0, at).trim();
      const b = d.text.slice(at).trim();
      if (at <= 0 || !a || !b) {
        toast.info("Click inside the comment where it should be split");
        return ds;
      }
      return [...ds.slice(0, i), { ...d, text: a }, withKey({ reviewer: d.reviewer, text: b }), ...ds.slice(i + 1)];
    });

  const remove = (i: number) => setDrafts((ds) => ds && ds.filter((_, j) => j !== i));

  async function save() {
    const clean = (drafts ?? [])
      .map((d) => ({ reviewer: d.reviewer.trim(), text: d.text.trim() }))
      .filter((d) => d.text);
    if (!clean.length) return;
    try {
      await add.mutateAsync(clean);
      toast.success(`Added ${clean.length} comment${clean.length === 1 ? "" : "s"} to round ${round.roundNo}`);
      onClose();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const count = drafts?.filter((d) => d.text.trim()).length ?? 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={drafts ? `Check the split (${count} comment${count === 1 ? "" : "s"})` : `Paste reviews, round ${round.roundNo}`}
      width={760}
      footer={
        drafts ? (
          <>
            <Button variant="ghost" onClick={() => setDrafts(null)} className="mr-auto">
              <ArrowLeft size={13} /> Back to the text
            </Button>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={save} disabled={!count || add.isPending} title={`${MOD}↵`}>
              {add.isPending && <Loader2 size={14} className="animate-spin" />}
              Add {count} comment{count === 1 ? "" : "s"}
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={split} disabled={!raw.trim() || splitting} title={`${MOD}↵`}>
              {splitting && <Loader2 size={14} className="animate-spin" />} Split into comments
            </Button>
          </>
        )
      }
    >
      <div
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            if (drafts) void save();
            else void split();
          }
        }}
      >
        {!drafts ? (
          <>
            <p className="mb-2 text-[12px] text-muted">
              Paste the full decision letter or reviewer reports. Headers like "Reviewer 2" or
              "Referee #1" and numbered points ("1.", "(2)", "R1.3", "Comment 4:") are detected.
              You can fix the split in the next step.
            </p>
            <Textarea
              autoFocus
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              rows={16}
              placeholder={"Reviewer 1\n1. The motivation in Section 2 is unclear…\n2. Please compare against …\n\nReviewer 2\n…"}
              className="font-mono text-[12px] leading-relaxed"
            />
            <div className="mt-2 text-[11px] text-muted">
              <Kbd>{MOD}↵</Kbd> split
            </div>
          </>
        ) : drafts.length === 0 ? (
          <div className="py-8 text-center text-[13px] text-muted">
            Nothing left. Go back to the text to try again.
          </div>
        ) : (
          <ol className="flex flex-col gap-2">
            {drafts.map((d, i) => {
              const newReviewer = i === 0 || drafts[i - 1].reviewer !== d.reviewer;
              return (
                <li
                  key={d.key}
                  className={clsx("rounded-lg border border-line bg-panel", newReviewer && i > 0 && "mt-2")}
                >
                  <div className="flex items-center gap-2 border-b border-line/70 px-2 py-1">
                    <span className="w-6 text-right text-[11px] tabular-nums text-muted">{i + 1}</span>
                    <input
                      value={d.reviewer}
                      onChange={(e) => patch(i, { reviewer: e.target.value })}
                      placeholder="General"
                      aria-label={`Reviewer for comment ${i + 1}`}
                      className="w-36 rounded bg-transparent px-1 text-[12px] font-semibold outline-none placeholder:text-muted hover:bg-sunken focus:bg-sunken"
                    />
                    <div className="flex-1" />
                    <ToolBtn label="Split at cursor" onClick={() => splitAt(i)}>
                      <Scissors size={12} />
                    </ToolBtn>
                    <ToolBtn label="Merge with next" onClick={() => mergeNext(i)} disabled={i === drafts.length - 1}>
                      <Combine size={12} />
                    </ToolBtn>
                    <ToolBtn label="Delete" onClick={() => remove(i)} danger>
                      <Trash2 size={12} />
                    </ToolBtn>
                  </div>
                  <textarea
                    value={d.text}
                    onChange={(e) => {
                      patch(i, { text: e.target.value });
                      carets.current.set(d.key, e.target.selectionStart);
                    }}
                    onSelect={(e) => carets.current.set(d.key, e.currentTarget.selectionStart)}
                    rows={Math.min(8, Math.max(2, Math.ceil(d.text.length / 95) + d.text.split("\n").length - 1))}
                    aria-label={`Comment ${i + 1}`}
                    className="block w-full resize-y rounded-b-lg bg-transparent px-3 py-2 text-[13px] leading-relaxed outline-none focus:bg-sunken/40"
                  />
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Dialog>
  );
}

function ToolBtn({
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
      title={label}
      aria-label={label}
      className={clsx(
        "flex items-center gap-1 rounded px-1.5 py-1 text-[11px] text-muted hover:bg-sunken disabled:opacity-30",
        danger ? "hover:text-danger" : "hover:text-ink",
      )}
    >
      {children}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
