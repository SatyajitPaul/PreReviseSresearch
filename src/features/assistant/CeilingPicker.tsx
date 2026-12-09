// M10 Paper Intelligence — Eco / Balanced / Performance cards (contract §5).
// Radio-like group; picking the maximum (Performance) asks for confirmation with the
// proposal's warning first.
import clsx from "clsx";
import { AlertTriangle, Check, Gauge, Leaf, Zap } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Button, Dialog } from "@/components/ui";
import type { CeilingMode, CeilingProposal } from "@/lib/types";
import { ceilingSummary, formatGb } from "./setup";

export const CEILING_MODES: CeilingMode[] = ["eco", "balanced", "performance"];

const MODE_META: Record<CeilingMode, { label: string; blurb: string; icon: ReactNode }> = {
  eco: {
    label: "Eco",
    blurb: "Lightest footprint. Slower answers, leaves the most room for other apps.",
    icon: <Leaf size={14} />,
  },
  balanced: {
    label: "Balanced",
    blurb: "Recommended. Good speed while you keep working in other apps.",
    icon: <Gauge size={14} />,
  },
  performance: {
    label: "Performance",
    blurb: "Maximum. Fastest answers; the computer may slow down while it works.",
    icon: <Zap size={14} />,
  },
};

export function modeLabel(mode: CeilingMode): string {
  return MODE_META[mode].label;
}

export function CeilingPicker({
  proposals,
  value,
  onChange,
  disabledReason,
  busy = false,
  label = "Resource ceiling",
}: {
  proposals: Partial<Record<CeilingMode, CeilingProposal>>;
  value: CeilingMode;
  /** Called with the chosen proposal (after the maximum-mode confirmation when needed). */
  onChange: (mode: CeilingMode, proposal: CeilingProposal) => void;
  /** Returns why a mode can't be chosen, or null when it can. */
  disabledReason?: (mode: CeilingMode) => string | null;
  busy?: boolean;
  label?: string;
}) {
  const [confirming, setConfirming] = useState<CeilingMode | null>(null);
  const refs = useRef<Partial<Record<CeilingMode, HTMLDivElement | null>>>({});

  const reasonFor = (m: CeilingMode): string | null => {
    if (!proposals[m]) return "Calculating…";
    return disabledReason?.(m) ?? null;
  };

  const pick = (m: CeilingMode) => {
    const p = proposals[m];
    if (!p || busy || reasonFor(m)) return;
    if (m === value) return;
    if (p.isMaximum) setConfirming(m);
    else onChange(m, p);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, m: CeilingMode) => {
    const i = CEILING_MODES.indexOf(m);
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      refs.current[CEILING_MODES[(i + 1) % CEILING_MODES.length]]?.focus();
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      refs.current[CEILING_MODES[(i + CEILING_MODES.length - 1) % CEILING_MODES.length]]?.focus();
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      pick(m);
    }
  };

  const confirmProposal = confirming ? proposals[confirming] : undefined;

  return (
    <>
      <div role="radiogroup" aria-label={label} className="grid gap-2 sm:grid-cols-3">
        {CEILING_MODES.map((m) => {
          const p = proposals[m];
          const reason = reasonFor(m);
          const checked = m === value;
          const meta = MODE_META[m];
          return (
            <div
              key={m}
              ref={(el) => {
                refs.current[m] = el;
              }}
              role="radio"
              aria-checked={checked}
              aria-disabled={!!reason || busy}
              tabIndex={checked ? 0 : -1}
              onClick={() => pick(m)}
              onKeyDown={(e) => onKeyDown(e, m)}
              title={reason ?? undefined}
              className={clsx(
                "relative flex flex-col gap-1 rounded-md border p-2.5 text-left outline-none transition",
                "focus-visible:ring-2 focus-visible:ring-accent/60",
                checked ? "border-accent bg-accent-soft" : "border-line bg-panel",
                reason || busy
                  ? "cursor-not-allowed opacity-55"
                  : !checked && "cursor-pointer hover:border-accent/50",
              )}
            >
              <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
                <span className={checked ? "text-accent" : "text-muted"}>{meta.icon}</span>
                {meta.label}
                {checked && <Check size={13} className="ml-auto text-accent" aria-hidden />}
              </div>
              <div className="text-[11px] leading-snug text-muted">{meta.blurb}</div>
              {p && (
                <div className="mt-0.5 text-[11px] tabular-nums text-ink/80">
                  {ceilingSummary(p.ceiling)}
                </div>
              )}
              {reason && proposals[m] && (
                <div className="mt-0.5 text-[11px] leading-snug text-muted">{reason}</div>
              )}
            </div>
          );
        })}
      </div>

      <Dialog
        open={!!confirming}
        onClose={() => setConfirming(null)}
        title={`Use ${confirming ? modeLabel(confirming) : ""} mode?`}
        width={440}
        footer={
          <>
            <Button size="sm" variant="ghost" onClick={() => setConfirming(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              variant="primary"
              autoFocus
              onClick={() => {
                if (confirming && confirmProposal) onChange(confirming, confirmProposal);
                setConfirming(null);
              }}
            >
              Use maximum
            </Button>
          </>
        }
      >
        {confirmProposal && (
          <div className="space-y-2 text-[12.5px]">
            <div className="flex items-start gap-2 text-ink">
              <AlertTriangle size={15} className="mt-0.5 shrink-0 text-warn" />
              <p>
                {confirmProposal.warning ??
                  "Your computer may slow down while Paper Intelligence works."}
              </p>
            </div>
            <p className="text-muted">
              Limit: {ceilingSummary(confirmProposal.ceiling)}. About{" "}
              {formatGb(confirmProposal.reserveGb)} of memory stays reserved for your other apps.
            </p>
          </div>
        )}
      </Dialog>
    </>
  );
}
