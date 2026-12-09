import { lazy, Suspense, useEffect } from "react";
import { HashRouter, Navigate, Route, Routes, useParams } from "react-router-dom";
import { Toaster } from "@/components/toast";
import { api } from "@/lib/ipc";
import { useLibrary, useSettings } from "@/lib/queries";
import { Shell } from "@/app/Shell";
import { UpdateBanner } from "@/app/UpdateBanner";
import { startAutoCheck } from "@/lib/updater";
import { startDeadlineChecks } from "@/lib/notifications";
import { Welcome } from "@/features/welcome/Welcome";
import { LibraryPage } from "@/features/library/LibraryPage";

// Heavy screens (pdf.js, CodeMirror, Settings, Projects) load on demand, in their own chunks.
const ProjectsPage = lazy(() =>
  import("@/features/write/ProjectsPage").then((m) => ({ default: m.ProjectsPage })),
);
const SettingsPage = lazy(() =>
  import("@/features/settings/SettingsPage").then((m) => ({ default: m.SettingsPage })),
);
const ReaderPage = lazy(() => import("@/features/reader/ReaderPage"));
const Workspace = lazy(() =>
  import("@/features/write/Workspace").then((m) => ({ default: m.Workspace })),
);
// Both tracker screens share one chunk.
const TrackerBoard = lazy(() => import("@/features/tracker/tracker").then((m) => ({ default: m.TrackerBoard })));
const ProjectTracker = lazy(() =>
  import("@/features/tracker/tracker").then((m) => ({ default: m.ProjectTracker })),
);
const KnowledgeGraphPage = lazy(() => import("@/features/graph/KnowledgeGraphPage"));

function WorkspaceRoute() {
  const { id } = useParams();
  return <Workspace key={id ?? ""} />;
}

function Lazy({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={<div className="flex h-full items-center justify-center text-muted">Loading…</div>}
    >
      {children}
    </Suspense>
  );
}

function useTheme() {
  const { data: settings } = useSettings();
  const theme = settings?.theme ?? "system";
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "dark" || (theme === "system" && mq.matches),
      );
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
}

export default function App() {
  useTheme();
  const { data: library, isLoading } = useLibrary();

  // Update checks run app-wide, including on the Welcome screen.
  useEffect(() => startAutoCheck(), []);

  // Quietly fetch the tiny starter model (Qwen3 0.6B, ~397 MB) in the background after
  // startup settles so Paper Intelligence works out of the box without inflating the installer.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void api.assistantEnsureStarterModel().catch(() => {});
    }, 4000);
    return () => window.clearTimeout(timer);
  }, []);

  // Deadline notifications while a library is open (checks now, then hourly).
  const libraryRoot = library?.root;
  useEffect(() => (libraryRoot ? startDeadlineChecks() : undefined), [libraryRoot]);

  if (isLoading) return null;

  return (
    <>
      {library ? (
        <HashRouter>
          <Routes>
            <Route element={<Shell library={library} />}>
              <Route index element={<Navigate to="/library" replace />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route
                path="/write"
                element={
                  <Lazy>
                    <ProjectsPage />
                  </Lazy>
                }
              />
              <Route
                path="/write/:id"
                element={
                  <Lazy>
                    <WorkspaceRoute />
                  </Lazy>
                }
              />
              <Route
                path="/read/:itemId"
                element={
                  <Lazy>
                    <ReaderPage />
                  </Lazy>
                }
              />
              <Route
                path="/tracker"
                element={
                  <Lazy>
                    <TrackerBoard />
                  </Lazy>
                }
              />
              <Route
                path="/tracker/:projectId"
                element={
                  <Lazy>
                    <ProjectTracker />
                  </Lazy>
                }
              />
              <Route
                path="/graph"
                element={
                  <Lazy>
                    <KnowledgeGraphPage />
                  </Lazy>
                }
              />
              <Route
                path="/settings"
                element={
                  <Lazy>
                    <SettingsPage />
                  </Lazy>
                }
              />
              <Route path="*" element={<Navigate to="/library" replace />} />
            </Route>
          </Routes>
        </HashRouter>
      ) : (
        <Welcome />
      )}
      <UpdateBanner besideRail={!!library} />
      <Toaster />
    </>
  );
}
