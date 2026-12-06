// Small building blocks shared by the tracker screens.
import clsx from "clsx";
import { CalendarClock, Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { daysUntil, deadlineTone, formatDaysLeft, formatPlainDate } from "./dates";
import { STAGE_DOT, STAGE_PILL, stageLabel } from "./stages";

export const TONE_CLASS = {
  overdue: "bg-danger/10 text-danger",
  soon: "bg-warn/15 text-warn",
  normal: "bg-sunken text-muted",
  none: "bg-sunken text-muted",
} as const;

/** "3 days left" pill, red when overdue and amber within a week. */
export function DeadlineBadge({
  due,
  label,
  muted,
  className,
}: {
  due: string | null;
  label?: string;
  muted?: boolean;
  className?: string;
}) {
  if (!due) return null;
  const days = daysUntil(due, new Date());
  const tone = muted ? "none" : deadlineTone(days);
  const text = formatDaysLeft(days) || due;
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
        TONE_CLASS[tone],
        className,
      )}
      title={`${label ? `${label}: ` : ""}${formatPlainDate(due)}`}
    >
      <CalendarClock size={11} />
      {label && <span className="font-normal opacity-80">{label}</span>}
      {text}
    </span>
  );
}

export function StageDot({ stage, className }: { stage: string; className?: string }) {
  return <span className={clsx("inline-block h-2 w-2 shrink-0 rounded-full", STAGE_DOT[stage], className)} />;
}

export function StagePill({ stage }: { stage: string }) {
  return (
    <span className={clsx("rounded px-1.5 py-0.5 text-[11px] font-medium", STAGE_PILL[stage] ?? "bg-sunken")}>
      {stageLabel(stage)}
    </span>
  );
}

/** Keep a fixed-position popover inside the window. */
function useClampedPosition(anchor: { x: number; y: number }, width: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.x, top: anchor.y });
  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 0;
    setPos({
      left: Math.max(8, Math.min(anchor.x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(anchor.y, window.innerHeight - h - 8)),
    });
  }, [anchor.x, anchor.y, width]);
  return { ref, pos };
}

/** Close on outside pointer-down and Escape. */
function useDismiss(ref: React.RefObject<HTMLElement | null>, onDismiss: () => void) {
  const cb = useRef(onDismiss);
  cb.current = onDismiss;
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) cb.current();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        cb.current();
      }
    };
    // Defer so the pointer-down that opened the popover doesn't close it.
    const t = setTimeout(() => window.addEventListener("pointerdown", down, true), 0);
    window.addEventListener("keydown", key, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [ref]);
}

/** Optional note after a stage change: Save, Skip (move without a note) or Esc (cancel the move). */
export function NotePopover({
  anchor,
  title,
  onSave,
  onCancel,
}: {
  anchor: { x: number; y: number };
  title: ReactNode;
  onSave: (note: string) => void;
  onCancel: () => void;
}) {
  const width = 300;
  const { ref, pos } = useClampedPosition(anchor, width);
  const [note, setNote] = useState("");
  useDismiss(ref, onCancel);
  return (
    <div
      ref={ref}
      role="dialog"
      aria-label="Stage change note"
      className="fixed z-50 rounded-xl border border-line bg-panel p-3 shadow-2xl"
      style={{ ...pos, width }}
    >
      <div className="mb-2 text-[12px] font-medium">{title}</div>
      <textarea
        autoFocus
        value={note}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSave(note.trim());
          }
        }}
        rows={2}
        placeholder="Add a note (optional), e.g. submission ID"
        className="w-full resize-none rounded-md border border-line bg-panel px-2 py-1.5 text-[13px] placeholder:text-muted/70 focus:border-accent focus:outline-none"
      />
      <div className="mt-2 flex items-center gap-2">
        <span className="text-[11px] text-muted">↵ save · Esc cancel</span>
        <div className="flex-1" />
        <Button size="sm" variant="ghost" onClick={() => onSave("")}>
          Skip
        </Button>
        <Button size="sm" variant="primary" onClick={() => onSave(note.trim())}>
          Save
        </Button>
      </div>
    </div>
  );
}

export interface MenuItem {
  key: string;
  label: ReactNode;
  checked?: boolean;
  disabled?: boolean;
  danger?: boolean;
}

/** Keyboard-navigable popover menu (↑↓, Enter, Esc). */
export function PopoverMenu({
  anchor,
  items,
  title,
  onPick,
  onClose,
}: {
  anchor: { x: number; y: number };
  items: MenuItem[];
  title?: string;
  onPick: (key: string) => void;
  onClose: () => void;
}) {
  const width = 200;
  const { ref, pos } = useClampedPosition(anchor, width);
  const [active, setActive] = useState(() => Math.max(0, items.findIndex((i) => !i.disabled && !i.checked)));
  useDismiss(ref, onClose);
  useEffect(() => ref.current?.focus(), [ref]);

  const move = (dir: 1 | -1) => {
    let i = active;
    for (let n = 0; n < items.length; n++) {
      i = (i + dir + items.length) % items.length;
      if (!items[i].disabled) break;
    }
    setActive(i);
  };

  return (
    <div
      ref={ref}
      role="menu"
      tabIndex={-1}
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          move(1);
        } else if (e.key === "ArrowUp") {
          e.preventDefault();
          move(-1);
        } else if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          const it = items[active];
          if (it && !it.disabled) onPick(it.key);
        }
      }}
      className="fixed z-50 rounded-lg border border-line bg-panel py-1 shadow-xl outline-none"
      style={{ ...pos, width }}
    >
      {title && <div className="px-3 pb-1 pt-0.5 text-[11px] font-medium uppercase tracking-wide text-muted">{title}</div>}
      {items.map((it, i) => (
        <button
          key={it.key}
          role="menuitem"
          disabled={it.disabled}
          onMouseEnter={() => setActive(i)}
          onClick={() => onPick(it.key)}
          className={clsx(
            "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] disabled:opacity-40",
            i === active && !it.disabled && "bg-sunken",
            it.danger && "text-danger",
          )}
        >
          <span className="flex-1 truncate">{it.label}</span>
          {it.checked && <Check size={13} className="text-accent" />}
        </button>
      ))}
    </div>
  );
}

/** Thin progress bar for "N of M addressed". */
export function Progress({ value, total, className }: { value: number; total: number; className?: string }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <div
      className={clsx("h-1.5 overflow-hidden rounded-full bg-sunken", className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={value}
    >
      <div
        className={clsx("h-full rounded-full transition-[width]", pct === 100 ? "bg-ok" : "bg-accent")}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl";
