import clsx from "clsx";
import { CheckCircle2, KanbanSquare, MessageSquareText, MoreHorizontal, PenLine } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, EmptyState, Kbd } from "@/components/ui";
import { toast } from "@/components/toast";
import { errorMessage } from "@/lib/ipc";
import { useSetProjectStage, useTrackerCards } from "@/lib/queries";
import type { Stage, TrackerCard } from "@/lib/types";
import { DONE_STAGES, STAGES, stageLabel } from "./stages";
import { DeadlineBadge, NotePopover, PopoverMenu, StageDot } from "./ui";

type Pt = { x: number; y: number };
/** A move waiting for its optional note. The card shows in the target column meanwhile. */
type Pending = { card: TrackerCard; stage: Stage; at: Pt };
type Drag = { id: number; offset: Pt; pos: Pt; width: number; over: Stage | null };

const DRAG_THRESHOLD = 5;

/** Return keyboard focus to a card after a popover closes (it may have moved column). */
function refocus(projectId: number) {
  requestAnimationFrame(() => {
    // Don't steal focus from something the user clicked to dismiss the popover.
    const active = document.activeElement;
    if (active && active !== document.body) return;
    document.querySelector<HTMLElement>(`[data-card-id="${projectId}"]`)?.focus();
  });
}

export default function TrackerBoard() {
  const { data: cards = [], isLoading } = useTrackerCards();
  const setStage = useSetProjectStage();
  const navigate = useNavigate();
  const [drag, setDrag] = useState<Drag | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [menu, setMenu] = useState<{ card: TrackerCard; at: Pt } | null>(null);

  const byStage = useMemo(() => {
    const m = new Map<string, TrackerCard[]>(STAGES.map((s) => [s, []]));
    for (const c of cards) {
      const stage = pending?.card.project.id === c.project.id ? pending.stage : c.project.stage;
      (m.get(stage) ?? m.get("idea")!).push(c);
    }
    return m;
  }, [cards, pending]);

  const active = cards.filter((c) => !DONE_STAGES.has(c.project.stage)).length;
  const openTotal = cards.reduce((n, c) => n + c.openComments, 0);

  const requestMove = useCallback((card: TrackerCard, stage: Stage, at: Pt) => {
    if (card.project.stage === stage) return;
    setPending({ card, stage, at });
  }, []);

  const commit = (note: string) => {
    if (!pending) return;
    const { card, stage } = pending;
    setPending(null);
    refocus(card.project.id);
    setStage.mutate(
      { id: card.project.id, stage, note },
      {
        onSuccess: () => toast.success(`Moved to ${stageLabel(stage)}`),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  };

  // ---------- pointer drag (no HTML5 DnD: Tauri's file-drop handler eats it on Windows) ----------
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    },
    [],
  );

  const onCardPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>, card: TrackerCard) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return;
      dragCleanupRef.current?.();
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      const start = { x: e.clientX, y: e.clientY };
      let started = false;
      el.setPointerCapture(e.pointerId);

      const stageAt = (p: Pt): Stage | null => {
        const col = document.elementFromPoint(p.x, p.y)?.closest<HTMLElement>("[data-stage]");
        return (col?.dataset.stage as Stage) ?? null;
      };
      const move = (ev: PointerEvent) => {
        const p = { x: ev.clientX, y: ev.clientY };
        if (!started) {
          if (Math.hypot(p.x - start.x, p.y - start.y) < DRAG_THRESHOLD) return;
          started = true;
        }
        setDrag({
          id: card.project.id,
          offset: { x: start.x - rect.left, y: start.y - rect.top },
          pos: p,
          width: rect.width,
          over: stageAt(p),
        });
      };
      const cleanup = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        el.removeEventListener("pointercancel", cancel);
        window.removeEventListener("keydown", esc, true);
        if (dragCleanupRef.current === cleanup) dragCleanupRef.current = null;
      };
      dragCleanupRef.current = cleanup;
      const up = (ev: PointerEvent) => {
        cleanup();
        const d = dragRef.current;
        setDrag(null);
        if (!started) {
          navigate(`/tracker/${card.project.id}`);
          return;
        }
        const target = d?.over ?? stageAt({ x: ev.clientX, y: ev.clientY });
        if (target) requestMove(card, target, { x: ev.clientX + 8, y: ev.clientY + 8 });
      };
      const cancel = () => {
        cleanup();
        setDrag(null);
      };
      const esc = (ev: KeyboardEvent) => {
        if (ev.key !== "Escape") return;
        ev.stopPropagation();
        started = false;
        cancel();
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
      el.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", esc, true);
    },
    [navigate, requestMove],
  );

  const onCardKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>, card: TrackerCard) => {
      const r = e.currentTarget.getBoundingClientRect();
      const at = { x: r.left + 12, y: r.bottom + 4 };
      if (e.key === "Enter") {
        navigate(`/tracker/${card.project.id}`);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        setMenu({ card, at });
      } else if (e.altKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        e.preventDefault();
        const i = STAGES.indexOf(card.project.stage as Stage);
        const next = STAGES[i + (e.key === "ArrowRight" ? 1 : -1)];
        if (next) requestMove(card, next, at);
      }
    },
    [navigate, requestMove],
  );

  const openMenu = useCallback((card: TrackerCard, at: Pt) => setMenu({ card, at }), []);

  // Grabbing cursor everywhere while dragging.
  useEffect(() => {
    if (!drag) return;
    document.body.style.cursor = "grabbing";
    return () => {
      document.body.style.cursor = "";
    };
  }, [drag]);

  const dragged = drag ? cards.find((c) => c.project.id === drag.id) : null;

  if (!isLoading && cards.length === 0) {
    return (
      <div className="flex h-full items-center justify-center">
        <div className="rounded-xl border border-dashed border-line px-10 py-14">
          <EmptyState icon={<KanbanSquare size={32} />} title="No papers to track yet">
            Every writing project appears here as a card. Move it from Idea to Accepted, collect
            reviewer comments and draft the response letter.
            <div className="mt-4">
              <Link to="/write">
                <Button variant="primary">
                  <PenLine size={14} /> Create a paper
                </Button>
              </Link>
            </div>
          </EmptyState>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-end justify-between px-8 pb-4 pt-8">
        <div>
          <h1 className="font-serif text-2xl font-semibold">Tracker</h1>
          <p className="mt-1 text-[13px] text-muted">
            {active} active {active === 1 ? "paper" : "papers"}
            {openTotal > 0 && ` · ${openTotal} open reviewer ${openTotal === 1 ? "comment" : "comments"}`}
          </p>
        </div>
        <div className="hidden text-[11px] text-muted md:block">
          Drag cards between columns · <Kbd>M</Kbd> move to… · <Kbd>⌥</Kbd>
          <Kbd>←</Kbd>
          <Kbd>→</Kbd> previous / next stage
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden px-6 pb-6">
        <div className="flex h-full gap-3">
          {STAGES.map((stage) => (
            <Column
              key={stage}
              stage={stage}
              cards={byStage.get(stage)!}
              isOver={drag?.over === stage && dragged?.project.stage !== stage}
              draggingId={drag?.id ?? null}
              pendingId={pending?.card.project.id ?? null}
              onPointerDown={onCardPointerDown}
              onKeyDown={onCardKeyDown}
              onMenu={openMenu}
            />
          ))}
        </div>
      </div>

      {drag && dragged && (
        <div
          className="pointer-events-none fixed z-50 rotate-[1.5deg] opacity-95"
          style={{ left: drag.pos.x - drag.offset.x, top: drag.pos.y - drag.offset.y, width: drag.width }}
        >
          <CardBody card={dragged} lifted />
        </div>
      )}

      {pending && (
        <NotePopover
          anchor={pending.at}
          title={
            <>
              Move to <span className="text-accent">{stageLabel(pending.stage)}</span>
            </>
          }
          onSave={commit}
          onCancel={() => {
            refocus(pending.card.project.id);
            setPending(null);
          }}
        />
      )}

      {menu && (
        <PopoverMenu
          anchor={menu.at}
          title="Move to…"
          items={STAGES.map((s) => ({
            key: s,
            label: (
              <span className="flex items-center gap-2">
                <StageDot stage={s} /> {stageLabel(s)}
              </span>
            ),
            checked: menu.card.project.stage === s,
          }))}
          onPick={(s) => {
            const { card, at } = menu;
            setMenu(null);
            if (card.project.stage === s) refocus(card.project.id);
            else requestMove(card, s as Stage, at);
          }}
          onClose={() => {
            refocus(menu.card.project.id);
            setMenu(null);
          }}
        />
      )}
    </div>
  );
}

const Column = memo(function Column({
  stage,
  cards,
  isOver,
  draggingId,
  pendingId,
  onPointerDown,
  onKeyDown,
  onMenu,
}: {
  stage: Stage;
  cards: TrackerCard[];
  isOver: boolean;
  draggingId: number | null;
  pendingId: number | null;
  onPointerDown: (e: React.PointerEvent<HTMLElement>, card: TrackerCard) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLElement>, card: TrackerCard) => void;
  onMenu: (card: TrackerCard, at: Pt) => void;
}) {
  const done = DONE_STAGES.has(stage);
  return (
    <section
      data-stage={stage}
      aria-label={stageLabel(stage)}
      className={clsx(
        "flex h-full w-64 shrink-0 flex-col rounded-xl border transition-colors",
        isOver ? "border-accent bg-accent-soft/60" : "border-transparent bg-sunken/70",
        done && !isOver && "opacity-75",
      )}
    >
      <div className="flex shrink-0 items-center gap-2 px-3 pb-2 pt-3">
        <StageDot stage={stage} />
        <h2 className={clsx("text-[12px] font-semibold", done && "text-muted")}>{stageLabel(stage)}</h2>
        <span className="text-[11px] tabular-nums text-muted">{cards.length || ""}</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
        {cards.map((c) => (
          <div
            key={c.project.id}
            role="button"
            data-card-id={c.project.id}
            tabIndex={0}
            aria-label={`${c.project.title}, ${stageLabel(c.project.stage)}. Enter to open, M to move`}
            onPointerDown={(e) => onPointerDown(e, c)}
            onKeyDown={(e) => onKeyDown(e, c)}
            className={clsx(
              "touch-none select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent",
              draggingId === c.project.id && "opacity-30",
              pendingId === c.project.id && "animate-pulse",
            )}
          >
            <CardBody card={c} muted={done} onMenu={(at) => onMenu(c, at)} />
          </div>
        ))}
        {cards.length === 0 && (
          <div
            className={clsx(
              "rounded-lg border border-dashed py-6 text-center text-[11px]",
              isOver ? "border-accent text-accent" : "border-line text-muted/70",
            )}
          >
            Drop here
          </div>
        )}
      </div>
    </section>
  );
});

function CardBody({
  card,
  muted,
  lifted,
  onMenu,
}: {
  card: TrackerCard;
  muted?: boolean;
  lifted?: boolean;
  onMenu?: (at: Pt) => void;
}) {
  const p = card.project;
  const showReviewDue = card.latestRoundDueAt && card.openComments > 0;
  return (
    <div
      className={clsx(
        "group relative cursor-default rounded-lg border border-line bg-panel p-3 transition-shadow",
        lifted ? "shadow-2xl" : "hover:border-accent/60 hover:shadow-sm",
      )}
    >
      <div className="pr-5 font-serif text-[14px] font-semibold leading-snug" title={p.title}>
        <span className="line-clamp-2">{p.title}</span>
      </div>
      {p.venue && <div className="mt-0.5 truncate text-[12px] text-muted">{p.venue}</div>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <DeadlineBadge due={p.deadline} muted={muted} />
        {showReviewDue && (
          <DeadlineBadge due={card.latestRoundDueAt} label={`R${card.latestRoundNo}`} muted={muted} />
        )}
        {card.latestRoundNo != null && !showReviewDue && (
          <span className="rounded bg-sunken px-1.5 py-0.5 text-[11px] text-muted">
            Round {card.latestRoundNo}
          </span>
        )}
        {card.totalComments > 0 &&
          (card.openComments > 0 ? (
            <span className="inline-flex items-center gap-1 rounded bg-accent-soft px-1.5 py-0.5 text-[11px] font-medium text-accent">
              <MessageSquareText size={11} /> {card.openComments} open
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded bg-ok/15 px-1.5 py-0.5 text-[11px] font-medium text-ok">
              <CheckCircle2 size={11} /> All addressed
            </span>
          ))}
      </div>
      {onMenu && (
        <button
          className="absolute right-1.5 top-1.5 rounded p-1 text-muted opacity-0 hover:bg-sunken hover:text-ink focus:opacity-100 group-hover:opacity-100"
          aria-label={`Move ${p.title} to…`}
          title="Move to… (M)"
          tabIndex={-1}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            onMenu({ x: r.left, y: r.bottom + 4 });
          }}
        >
          <MoreHorizontal size={14} />
        </button>
      )}
    </div>
  );
}
