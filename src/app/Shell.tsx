import clsx from "clsx";
import { BookOpen, KanbanSquare, Network, PenLine, Search, Settings } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import appIcon from "@/assets/app-icon.svg";
import { useWorkspace } from "@/features/write/store";
import type { LibraryInfo } from "@/lib/types";
import { CommandPalette } from "./CommandPalette";

const NAV = [
  { to: "/library", label: "Library", icon: BookOpen },
  { to: "/write", label: "Write", icon: PenLine },
  { to: "/tracker", label: "Tracker", icon: KanbanSquare },
  { to: "/graph", label: "Graph", icon: Network },
];

export function Shell({ library }: { library: LibraryInfo }) {
  const name = library.root.split(/[\\/]/).filter(Boolean).pop();
  const location = useLocation();
  const zenMode = useWorkspace((s) => s.zenMode);
  const hideRail = zenMode && location.pathname.startsWith("/write/");
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Global Command Palette shortcut: ⌘P / Ctrl+P or ⌘K / Ctrl+K
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey) {
        const k = e.key.toLowerCase();
        if (k === "p" || k === "k") {
          e.preventDefault();
          setPaletteOpen((v) => !v);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex h-full">
      {!hideRail && (
        <nav className="flex w-[68px] shrink-0 flex-col items-center gap-1 border-r border-line bg-sunken py-3">
          <img
            src={appIcon}
            alt="PreReviseResearch"
            title={`PreReviseResearch${import.meta.env.DEV ? " [DEV]" : ""}: ${name}`}
            draggable={false}
            className="mb-1 h-11 w-11"
          />
          {import.meta.env.DEV && (
            <span
              title="Development build — isolated from installed production app"
              className="mb-1 rounded bg-accent-soft px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-accent"
            >
              DEV
            </span>
          )}
          <button
            type="button"
            onClick={() => setPaletteOpen(true)}
            title="Command Palette (⌘P / Ctrl+P)"
            className="mb-1 flex w-14 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-medium text-muted hover:bg-panel/60 hover:text-ink"
          >
            <Search size={17} />
            Jump
          </button>
          {NAV.map(({ to, label, icon: Icon }) => (
            <RailLink key={to} to={to} label={label} icon={<Icon size={18} />} />
          ))}
          <div className="flex-1" />
          <RailLink to="/settings" label="Settings" icon={<Settings size={18} />} />
        </nav>
      )}
      <main className="min-w-0 flex-1">
        <Outlet />
      </main>
      {paletteOpen && <CommandPalette open onClose={() => setPaletteOpen(false)} />}
    </div>
  );
}

function RailLink({ to, label, icon }: { to: string; label: string; icon: React.ReactNode }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        clsx(
          "flex w-14 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10px] font-medium",
          isActive ? "bg-panel text-accent shadow-sm" : "text-muted hover:text-ink",
        )
      }
    >
      {icon}
      {label}
    </NavLink>
  );
}
