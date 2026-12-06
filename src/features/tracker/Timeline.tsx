import { History } from "lucide-react";
import { useMemo } from "react";
import { EmptyState } from "@/components/ui";
import { useStageHistory } from "@/lib/queries";
import type { Project } from "@/lib/types";
import { formatTimestamp } from "./dates";
import { stageLabel } from "./stages";
import { StageDot } from "./ui";

export function Timeline({ project }: { project: Project }) {
  const { data: events = [], isLoading } = useStageHistory(project.id);
  const newestFirst = useMemo(() => [...events].reverse(), [events]);

  if (!isLoading && events.length === 0) {
    return (
      <EmptyState icon={<History size={28} />} title="No stage changes yet">
        Move this paper to another stage (from the header or the board) and each step shows up
        here with its date and note.
      </EmptyState>
    );
  }

  return (
    <div className="h-full overflow-y-auto">
      <ol className="mx-auto max-w-2xl px-8 py-6">
        {newestFirst.map((ev) => (
          <li key={ev.id} className="relative flex gap-4 pb-6">
            {/* Connector down to the next (older) entry, ending at "Project created". */}
            <span className="absolute left-[5px] top-4 h-full w-px bg-line" aria-hidden />
            <StageDot stage={ev.stage} className="mt-1.5 h-[11px] w-[11px] ring-4 ring-bg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] font-semibold">{stageLabel(ev.stage)}</span>
                <time className="text-[12px] text-muted" dateTime={ev.at}>
                  {formatTimestamp(ev.at)}
                </time>
              </div>
              {ev.note && (
                <p className="mt-1 whitespace-pre-wrap rounded-lg border border-line bg-panel px-3 py-2 text-[13px] select-text">
                  {ev.note}
                </p>
              )}
            </div>
          </li>
        ))}
        <li className="flex gap-4 text-[12px] text-muted">
          <span className="mt-1 h-[11px] w-[11px] shrink-0 rounded-full border border-line" />
          Project created {formatTimestamp(project.createdAt)}
        </li>
      </ol>
    </div>
  );
}
