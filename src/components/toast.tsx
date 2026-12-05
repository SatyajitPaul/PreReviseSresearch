import clsx from "clsx";
import { create } from "zustand";

type Kind = "info" | "success" | "error";
interface Toast {
  id: number;
  kind: Kind;
  text: string;
}

const useToasts = create<{ toasts: Toast[]; push: (k: Kind, t: string) => void }>((set) => ({
  toasts: [],
  push: (kind, text) => {
    const id = Date.now() + Math.random();
    set((s) => ({ toasts: [...s.toasts, { id, kind, text }] }));
    setTimeout(
      () => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
      kind === "error" ? 6000 : 3200,
    );
  },
}));

export const toast = {
  info: (t: string) => useToasts.getState().push("info", t),
  success: (t: string) => useToasts.getState().push("success", t),
  error: (t: string) => useToasts.getState().push("error", t),
};

export function Toaster() {
  const toasts = useToasts((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={clsx(
            "pointer-events-auto max-w-sm rounded-lg border px-3 py-2 text-[13px] shadow-lg bg-panel",
            t.kind === "error" && "border-danger/40 text-danger",
            t.kind === "success" && "border-ok/40",
            t.kind === "info" && "border-line",
          )}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
