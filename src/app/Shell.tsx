import clsx from "clsx";
import { BookOpen, KanbanSquare, PenLine, Settings } from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import appIcon from "@/assets/app-icon.svg";
import type { LibraryInfo } from "@/lib/types";

const NAV = [
  { to: "/library", label: "Library", icon: BookOpen },
  { to: "/write", label: "Write", icon: PenLine },
  { to: "/tracker", label: "Tracker", icon: KanbanSquare },
];

export function Shell({ library }: { library: LibraryInfo }) {
  const name = library.root.split(/[\\/]/).filter(Boolean).pop();
  return (
    <div className="flex h-full">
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
        {NAV.map(({ to, label, icon: Icon }) => (
          <RailLink key={to} to={to} label={label} icon={<Icon size={18} />} />
        ))}
        <div className="flex-1" />
        <RailLink to="/settings" label="Settings" icon={<Settings size={18} />} />
      </nav>
      <main className="min-w-0 flex-1">
        <Outlet />
      </main>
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
