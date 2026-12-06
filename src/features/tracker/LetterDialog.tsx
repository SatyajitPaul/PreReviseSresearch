// Loaded lazily from Reviews: it pulls in PdfPreview (pdf.js).
import { useQueryClient } from "@tanstack/react-query";
import { AlertCircle, Loader2, PenLine, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, Dialog } from "@/components/ui";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import { keys } from "@/lib/queries";
import type { CompileResponse, Project, ReviewRound } from "@/lib/types";
import { PdfPreview } from "@/features/write/PdfPreview";
import { flushPendingResponses } from "./autosave";

type State =
  | { phase: "generating" | "compiling"; path: string | null }
  | { phase: "done"; path: string; result: CompileResponse }
  | { phase: "error"; path: string | null; message: string };

export default function LetterDialog({
  project,
  round,
  onClose,
}: {
  project: Project;
  round: ReviewRound;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [state, setState] = useState<State>({ phase: "generating", path: null });
  const [version, setVersion] = useState(0);
  const run = useRef(0);

  const generate = useCallback(async () => {
    const n = ++run.current;
    let path: string | null = null;
    try {
      setState({ phase: "generating", path: null });
      await flushPendingResponses();
      path = await api.generateResponseLetter(round.id);
      if (n !== run.current) return;
      setState({ phase: "compiling", path });
      const result = await api.compileProject(project.id, false, path);
      if (n !== run.current) return;
      setState({ phase: "done", path, result });
      setVersion((v) => v + 1);
      qc.invalidateQueries({ queryKey: keys.projectFiles(project.id) });
    } catch (e) {
      if (n === run.current) setState({ phase: "error", path, message: errorMessage(e) });
    }
  }, [project.id, round.id, qc]);

  useEffect(() => {
    void generate();
    return () => {
      run.current++;
    };
  }, [generate]);

  const openInEditor = (line?: number) => {
    if (!state.path) return;
    const q = new URLSearchParams({ file: state.path });
    if (line) q.set("line", String(line));
    navigate(`/write/${project.id}?${q}`);
  };

  const onInverse = useCallback(
    async (page: number, x: number, y: number) => {
      try {
        const hit = await api.synctexInverse(project.id, page, x, y);
        if (hit) {
          const q = new URLSearchParams({ file: hit.path, line: String(hit.line) });
          navigate(`/write/${project.id}?${q}`);
        }
      } catch (e) {
        toast.info(errorMessage(e));
      }
    },
    [navigate, project.id],
  );

  const busy = state.phase === "generating" || state.phase === "compiling";
  const result = state.phase === "done" ? state.result : null;
  const errors = result?.problems.filter((p) => p.severity === "error") ?? [];

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Response letter, round ${round.roundNo}`}
      width={880}
      footer={
        <>
          <span className="mr-auto self-center font-mono text-[11px] text-muted">{state.path ?? ""}</span>
          <Button variant="ghost" onClick={() => openInEditor()} disabled={!state.path}>
            <PenLine size={13} /> Edit in editor
          </Button>
          <Button onClick={() => void generate()} disabled={busy}>
            {busy ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} Regenerate
          </Button>
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="flex h-[58vh] flex-col gap-2">
        {state.phase === "error" && (
          <Banner>
            {state.message}
          </Banner>
        )}
        {result && !result.success && (
          <Banner>
            The letter didn't compile.{" "}
            {errors.slice(0, 3).map((p, i) => (
              <button
                key={i}
                className="block text-left underline-offset-2 hover:underline"
                onClick={() => openInEditor(p.line ?? undefined)}
              >
                {p.line ? `Line ${p.line}: ` : ""}
                {p.message}
              </button>
            ))}
            <span className="mt-1 block text-muted">
              Responses are inserted as LaTeX, so check for unescaped characters such as % or &amp;.
            </span>
          </Banner>
        )}
        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-line">
          <PdfPreview
            pdfPath={result?.pdfPath ?? null}
            version={version}
            syncTarget={null}
            onInverse={onInverse}
            compiling={busy}
          />
        </div>
      </div>
    </Dialog>
  );
}

function Banner({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex shrink-0 gap-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[12px] text-danger">
      <AlertCircle size={14} className="mt-0.5 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}
