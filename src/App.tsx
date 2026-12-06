import { lazy, Suspense, useEffect } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/toast";
import { useLibrary, useSettings } from "@/lib/queries";
import { Shell } from "@/app/Shell";
import { UpdateBanner } from "@/app/UpdateBanner";
import { startAutoCheck } from "@/lib/updater";
import { startDeadlineChecks } from "@/lib/notifications";
import { Welcome } from "@/features/welcome/Welcome";
import { LibraryPage } from "@/features/library/LibraryPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { ProjectsPage } from "@/features/write/ProjectsPage";

// Heavy screens (pdf.js, CodeMirror) load on demand, in their own chunks.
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
              <Route path="/write" element={<ProjectsPage />} />
              <Route
                path="/write/:id"
                element={
                  <Lazy>
                    <Workspace />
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
              <Route path="/settings" element={<SettingsPage />} />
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
