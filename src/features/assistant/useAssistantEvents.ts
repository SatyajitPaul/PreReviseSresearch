// M10 Paper Intelligence — subscribes to the backend's assistant events (contract §16.2).
// `assistant://state` writes the status straight into the query cache; `assistant://progress`
// is returned as local state together with a smoothed download speed for the ETA.
import { useQueryClient } from "@tanstack/react-query";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";
import { keys } from "@/lib/queries";
import { ASSISTANT_EVENTS, type AssistantStatus, type JobProgress } from "@/lib/types";
import { smoothSpeed, type SpeedSample } from "./speed";

export interface AssistantEventsState {
  /** Latest progress event (null until one arrives). */
  progress: JobProgress | null;
  /** Exponentially smoothed bytes per second for the current job (0 when unknown). */
  bytesPerSec: number;
}

export interface AssistantEvents extends AssistantEventsState {
  /** Forget the last progress event (e.g. after removing data, so no stale "paused" banner). */
  clearProgress: () => void;
}

export function useAssistantEvents(): AssistantEvents {
  const qc = useQueryClient();
  const [state, setState] = useState<AssistantEventsState>({ progress: null, bytesPerSec: 0 });
  const sample = useRef<SpeedSample | null>(null);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];
    const keep = (p: Promise<UnlistenFn>) =>
      p
        .then((un) => {
          if (disposed) un();
          else unlisteners.push(un);
        })
        .catch(() => {
          // Not running inside Tauri (e.g. tests): nothing to listen to.
        });

    keep(
      listen<AssistantStatus>(ASSISTANT_EVENTS.state, (e) => {
        qc.setQueryData(keys.assistantStatus, e.payload);
        qc.invalidateQueries({ queryKey: keys.assistantModels });
      }),
    );

    keep(
      listen<JobProgress>(ASSISTANT_EVENTS.progress, (e) => {
        const p = e.payload;
        const next = smoothSpeed(sample.current, p, performance.now());
        sample.current = next;
        setState({ progress: p, bytesPerSec: next.bytesPerSec });
        if (p.phase !== "running") {
          sample.current = null;
          qc.invalidateQueries({ queryKey: keys.assistantStatus });
          qc.invalidateQueries({ queryKey: keys.assistantModels });
        }
      }),
    );

    return () => {
      disposed = true;
      unlisteners.forEach((un) => un());
    };
  }, [qc]);

  const clearProgress = useCallback(() => {
    sample.current = null;
    setState({ progress: null, bytesPerSec: 0 });
  }, []);

  return { ...state, clearProgress };
}
