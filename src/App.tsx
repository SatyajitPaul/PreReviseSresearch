import { useEffect } from "react";
import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "@/components/toast";
import { useLibrary, useSettings } from "@/lib/queries";
import { Shell } from "@/app/Shell";
import { Welcome } from "@/features/welcome/Welcome";
import { LibraryPage } from "@/features/library/LibraryPage";
import { SettingsPage } from "@/features/settings/SettingsPage";
import { ComingSoon } from "@/app/ComingSoon";
import { ProjectsPage } from "@/features/write/ProjectsPage";
import { Workspace } from "@/features/write/Workspace";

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
              <Route path="/write/:id" element={<Workspace />} />
              <Route
                path="/tracker"
                element={
                  <ComingSoon
                    title="Submission & revision tracker"
                    text="Kanban of your papers by stage, reviewer comments with responses, auto-generated response letters and version snapshots."
                  />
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
      <Toaster />
    </>
  );
}
