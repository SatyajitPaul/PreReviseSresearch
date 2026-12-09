// M10 Paper Intelligence — model cards (contract §4). Generators are the choices; the
// embedder is listed once as an included dependency. Every quality/speed figure is labeled
// as an estimate unless measured.
import { openUrl } from "@tauri-apps/plugin-opener";
import clsx from "clsx";
import { Check, Download, ExternalLink, Loader2, Package } from "lucide-react";
import { memo, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Button } from "@/components/ui";
import type { ModelCard, ModelList } from "@/lib/types";
import { formatBytes, formatGb, formatTps, qualityText } from "./setup";

function openExternal(e: MouseEvent, url: string) {
  e.preventDefault();
  e.stopPropagation();
  openUrl(url).catch(() => {});
}

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      onClick={(e) => openExternal(e, href)}
      className="inline-flex items-center gap-0.5 text-accent hover:underline"
    >
      {children}
      <ExternalLink size={9} aria-hidden />
    </a>
  );
}

function speedText(m: ModelCard): string {
  if (!m.speed) return "Speed: no estimate for this computer";
  if (m.speed.measured) return `Speed: ${formatTps(m.speed.minTps)} (measured)`;
  const lo = Math.round(m.speed.minTps);
  const hi = Math.round(m.speed.maxTps);
  return `Speed: ${lo === hi ? lo : `${lo}–${hi}`} tok/s (estimate)`;
}

function indexText(secs: number | null): string | null {
  if (secs == null || !(secs > 0)) return null;
  return secs < 60
    ? `~${Math.round(secs)} s to index a typical paper (estimate)`
    : `~${Math.round(secs / 60)} min to index a typical paper (estimate)`;
}

/** Initial selection: preferred if supported, else recommended, else the first supported generator. */
export function initialModelId(list: ModelList, preferred: string | null): string | null {
  const gens = list.models.filter((m) => m.role === "generator");
  const ok = (id: string | null) => !!id && gens.some((m) => m.id === id && m.support.supported);
  if (ok(preferred)) return preferred;
  if (ok(list.recommendedId)) return list.recommendedId;
  return gens.find((m) => m.support.supported)?.id ?? null;
}

const ModelCardView = memo(function ModelCardView({
  m,
  checked,
  focusable,
  onSelect,
  onKeyDown,
  cardRef,
}: {
  m: ModelCard;
  checked: boolean;
  focusable: boolean;
  onSelect: (id: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLDivElement>, id: string) => void;
  cardRef: (el: HTMLDivElement | null) => void;
}) {
  const disabled = !m.support.supported;
  const idx = indexText(m.indexSecondsEstimate);
  return (
    <div
      ref={cardRef}
      role="radio"
      aria-checked={checked}
      aria-disabled={disabled}
      aria-label={m.name}
      tabIndex={focusable ? 0 : -1}
      onClick={() => !disabled && onSelect(m.id)}
      onKeyDown={(e) => onKeyDown(e, m.id)}
      className={clsx(
        "rounded-md border p-2.5 outline-none transition focus-visible:ring-2 focus-visible:ring-accent/60",
        checked ? "border-accent bg-accent-soft" : "border-line bg-panel",
        disabled ? "cursor-not-allowed opacity-55" : !checked && "cursor-pointer hover:border-accent/50",
      )}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[12.5px] font-medium text-ink">{m.name}</span>
        {m.recommended && (
          <span className="rounded bg-accent px-1.5 py-px text-[10px] font-semibold text-white dark:text-[#0f1420]">
            Recommended
          </span>
        )}
        {m.installed && (
          <span className="rounded bg-ok/15 px-1.5 py-px text-[10px] font-medium text-ok">
            Installed
          </span>
        )}
        {checked && <Check size={13} className="ml-auto text-accent" aria-hidden />}
      </div>

      <div className="mt-1 grid gap-0.5 text-[11.5px] text-muted">
        <div>
          <span className="text-ink/85">Quality: {qualityText(m.quality)}</span>
          <span> · {m.quality.paramsB}B params, {m.quality.quant}</span>
        </div>
        <div>
          {m.quality.basis === "sizeOnly" ? "Not enough published data. " : null}
          {m.quality.sources.length > 0 && (
            <>
              Sources:{" "}
              {m.quality.sources.map((s, i) => (
                <span key={s.url}>
                  {i > 0 && ", "}
                  <ExtLink href={s.url}>{s.name}</ExtLink> ({s.date})
                </span>
              ))}
              .{" "}
            </>
          )}
          Results on your papers may differ.
        </div>
        <div className="tabular-nums">{speedText(m)}</div>
        <div className="tabular-nums">
          Download {formatBytes(m.downloadBytes)} · needs {formatGb(m.requirements.ramGb)} RAM
          {m.requirements.vramGb != null ? ` (${formatGb(m.requirements.vramGb)} GPU memory)` : ""} ·{" "}
          {formatGb(m.requirements.diskGb)} disk
        </div>
        {idx && <div>{idx}</div>}
        {disabled && m.support.reason && (
          <div className="font-medium text-ink/80">Not available: {m.support.reason}</div>
        )}
      </div>
    </div>
  );
});

export function ModelPicker({
  list,
  selectedId,
  onSelect,
  onDownload,
  busy,
}: {
  list: ModelList;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onDownload: (id: string) => void;
  busy: boolean;
}) {
  const gens = list.models.filter((m) => m.role === "generator");
  const embedder = list.models.find((m) => m.role === "embedder");
  const selected = gens.find((m) => m.id === selectedId) ?? null;
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  const focusId = selected?.id ?? gens.find((m) => m.support.supported)?.id ?? gens[0]?.id;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, id: string) => {
    const i = gens.findIndex((m) => m.id === id);
    let next = -1;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (i + 1) % gens.length;
    else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (i + gens.length - 1) % gens.length;
    else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      const m = gens[i];
      if (m?.support.supported) onSelect(m.id);
      return;
    }
    if (next >= 0) {
      e.preventDefault();
      refs.current[gens[next].id]?.focus();
    }
  };

  return (
    <div>
      <div role="radiogroup" aria-label="Model" className="grid gap-2">
        {gens.map((m) => (
          <ModelCardView
            key={m.id}
            m={m}
            checked={m.id === selectedId}
            focusable={m.id === focusId}
            onSelect={onSelect}
            onKeyDown={onKeyDown}
            cardRef={(el) => {
              refs.current[m.id] = el;
            }}
          />
        ))}
      </div>

      {embedder && !embedder.installed && (
        <div className="mt-2 flex items-center gap-1.5 text-[11.5px] text-muted">
          <Package size={12} aria-hidden />
          Included: {embedder.name} ({formatBytes(embedder.sizeBytes)}), used to find relevant
          passages.
        </div>
      )}

      {selected && (
        <div className="mt-3 rounded-md border border-line bg-panel p-2.5 text-[11.5px] text-muted">
          <p>
            Downloads from the publisher's official page:{" "}
            <ExtLink href={selected.officialSource}>{selected.officialSource}</ExtLink>. Model
            license: {selected.license}.
            {selected.downloadBytes > selected.sizeBytes &&
              " The total includes the local runtime and the passage-search model when they are not installed yet."}
          </p>
          <div className="mt-2.5 flex items-center gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={busy || !selected.support.supported}
              onClick={() => onDownload(selected.id)}
            >
              {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              {selected.installed && selected.downloadBytes === 0
                ? "Use this model"
                : `Download ${formatBytes(selected.downloadBytes)}`}
            </Button>
            <span className="text-[11px]">You can pause and resume at any time.</span>
          </div>
        </div>
      )}
    </div>
  );
}
