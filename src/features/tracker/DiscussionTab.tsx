import clsx from "clsx";
import {
  CheckCircle2,
  Circle,
  Copy,
  CornerDownRight,
  MessageCircle,
  Send,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Input, Select } from "@/components/ui";
import { toast } from "@/components/toast";
import { writeText } from "@/features/library/clipboard";
import { relativeDate } from "@/lib/format";
import { errorMessage } from "@/lib/ipc";
import {
  useCreateDiscussion,
  useDeleteDiscussion,
  useDiscussions,
  useProjectFiles,
  useUpdateDiscussion,
} from "@/lib/queries";
import type { DiscussionKind, Project } from "@/lib/types";

const KIND_META: Record<DiscussionKind, { label: string; tone: string }> = {
  meeting: { label: "Meeting", tone: "bg-accent-soft text-accent" },
  advisor: { label: "Advisor Feedback", tone: "bg-warn/15 text-warn" },
  decision: { label: "Decision", tone: "bg-ok/15 text-ok" },
  question: { label: "Open Question", tone: "bg-danger/15 text-danger" },
  note: { label: "Co-author Note", tone: "bg-sunken text-muted" },
};

export function DiscussionTab({ project }: { project: Project }) {
  const navigate = useNavigate();
  const { data: entries = [] } = useDiscussions(project.id);
  const { data: files = [] } = useProjectFiles(project.id);
  const create = useCreateDiscussion(project.id);
  const update = useUpdateDiscussion(project.id);
  const remove = useDeleteDiscussion(project.id);

  const [author, setAuthor] = useState("Advisor");
  const [kind, setKind] = useState<DiscussionKind>("advisor");
  const [body, setBody] = useState("");
  const [linkedFile, setLinkedFile] = useState("");
  const [linkedLine, setLinkedLine] = useState("");
  const [filter, setFilter] = useState<"all" | "open" | DiscussionKind>("all");

  const texFiles = useMemo(
    () => files.filter((f) => !f.isDir && f.path.endsWith(".tex")).map((f) => f.path),
    [files],
  );

  const visible = useMemo(() => {
    if (filter === "all") return entries;
    if (filter === "open") return entries.filter((e) => !e.resolved);
    return entries.filter((e) => e.kind === filter);
  }, [entries, filter]);

  function submit() {
    if (!body.trim()) return;
    const lineNum = Number(linkedLine) > 0 ? Number(linkedLine) : null;
    create.mutate(
      {
        author: author.trim() || "Me",
        kind,
        body: body.trim(),
        linkedFile: linkedFile || null,
        linkedLine: linkedFile ? lineNum : null,
      },
      {
        onSuccess: () => {
          setBody("");
          setLinkedLine("");
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  }

  function exportMarkdown() {
    const md = [
      `# Discussion Log — ${project.title}`,
      "",
      ...entries.map(
        (e) =>
          `- **[${KIND_META[e.kind].label}]** *${e.author}* (${e.createdAt.slice(0, 10)})${e.resolved ? " ✓ Resolved" : ""}${
            e.linkedFile ? ` \`${e.linkedFile}${e.linkedLine ? `:${e.linkedLine}` : ""}\`` : ""
          }\n  ${e.body.replace(/\n/g, "\n  ")}`,
      ),
    ].join("\n");
    void writeText(md).then(() => toast.success("Copied discussion log as Markdown"));
  }

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-4xl space-y-4 px-6 py-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold">Discussion, Advisor &amp; Decision Log</h2>
            <p className="text-[12px] text-muted">
              Record meeting notes, advisor feedback, co-author decisions, and open questions linked
              to exact LaTeX lines.
            </p>
          </div>
          <Button size="sm" onClick={exportMarkdown} disabled={entries.length === 0}>
            <Copy size={13} /> Copy Markdown
          </Button>
        </div>

        {/* Composer */}
        <div className="rounded-xl border border-line bg-panel p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Who (Me, Advisor, Co-author…)"
              className="h-7 w-40 text-[12px]"
            />
            <Select
              value={kind}
              onChange={(e) => setKind(e.target.value as DiscussionKind)}
              className="h-7 w-40 text-[12px]"
            >
              <option value="advisor">Advisor Feedback</option>
              <option value="meeting">Meeting Note</option>
              <option value="decision">Decision</option>
              <option value="question">Open Question</option>
              <option value="note">Co-author Note</option>
            </Select>
            <Select
              value={linkedFile}
              onChange={(e) => setLinkedFile(e.target.value)}
              className="h-7 w-40 text-[12px]"
            >
              <option value="">Link .tex file (optional)</option>
              {texFiles.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </Select>
            {linkedFile && (
              <Input
                value={linkedLine}
                onChange={(e) => setLinkedLine(e.target.value.replace(/\D/g, ""))}
                placeholder="Line"
                className="h-7 w-20 font-mono text-[12px]"
              />
            )}
          </div>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                submit();
              }
            }}
            rows={3}
            placeholder="Write a meeting note, design decision, advisor comment, or open question… (⌘↵ to post)"
            className="w-full rounded-md border border-line bg-sunken/40 p-2.5 text-[12.5px] leading-relaxed text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="primary"
              disabled={!body.trim() || create.isPending}
              onClick={submit}
            >
              <Send size={12} /> Log entry
            </Button>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
          {(
            [
              ["all", `All (${entries.length})`],
              ["open", `Open (${entries.filter((e) => !e.resolved).length})`],
              ["advisor", "Advisor"],
              ["decision", "Decisions"],
              ["question", "Questions"],
              ["meeting", "Meetings"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={clsx(
                "rounded-full border px-2.5 py-0.5 transition",
                filter === k
                  ? "border-accent bg-accent-soft font-medium text-accent"
                  : "border-line bg-panel text-muted hover:text-ink",
              )}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Entries */}
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line py-12 text-center text-[13px] text-muted">
            <MessageCircle size={24} className="mb-2 opacity-50" />
            No discussion entries in this view yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {visible.map((e) => (
              <div
                key={e.id}
                className={clsx(
                  "group rounded-xl border border-line bg-panel p-3.5 transition",
                  e.resolved && "opacity-70",
                )}
              >
                <div className="flex flex-wrap items-center gap-2 text-[12px]">
                  <span className="font-semibold text-ink">{e.author}</span>
                  <span
                    className={clsx(
                      "rounded px-1.5 py-0.5 text-[10px] font-medium",
                      KIND_META[e.kind].tone,
                    )}
                  >
                    {KIND_META[e.kind].label}
                  </span>
                  <span className="text-[11px] text-muted">{relativeDate(e.createdAt)}</span>
                  {e.linkedFile && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/write/${project.id}?file=${encodeURIComponent(e.linkedFile!)}${
                            e.linkedLine ? `&line=${e.linkedLine}` : ""
                          }`,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded bg-sunken px-1.5 py-0.5 font-mono text-[10px] text-accent hover:underline"
                    >
                      <CornerDownRight size={10} />
                      {e.linkedFile}
                      {e.linkedLine ? `:${e.linkedLine}` : ""}
                    </button>
                  )}
                  <div className="flex-1" />
                  <button
                    type="button"
                    onClick={() =>
                      update.mutate({
                        id: e.id,
                        author: e.author,
                        kind: e.kind,
                        body: e.body,
                        resolved: !e.resolved,
                        linkedFile: e.linkedFile,
                        linkedLine: e.linkedLine,
                      })
                    }
                    className={clsx(
                      "inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px]",
                      e.resolved
                        ? "bg-ok/15 text-ok"
                        : "text-muted hover:bg-sunken hover:text-ink",
                    )}
                  >
                    {e.resolved ? <CheckCircle2 size={12} /> : <Circle size={12} />}
                    {e.resolved ? "Resolved" : "Mark resolved"}
                  </button>
                  <button
                    type="button"
                    onClick={() => remove.mutate(e.id)}
                    className="rounded p-1 text-muted opacity-0 hover:text-danger group-hover:opacity-100"
                    aria-label="Delete entry"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-[13px] leading-relaxed text-ink">
                  {e.body}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
