import clsx from "clsx";
import {
  BookMarked,
  BookOpenCheck,
  Circle,
  Folder,
  FolderPlus,
  Inbox,
  Library as LibraryIcon,
  Hash,
  PenLine,
  Link2,
  Trash2,
  Pencil,
  CircleDot,
} from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "@/components/toast";
import { api, errorMessage } from "@/lib/ipc";
import {
  useCollections,
  useItemsUsageSummary,
  useProjects,
  useRefreshLibrary,
  useTags,
} from "@/lib/queries";
import { useInternalDrag } from "./internalDrag";
import { useLibraryUi, type View } from "./store";

function sameView(a: View, b: View) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function SidebarRow({
  v,
  currentView,
  onSelect,
  icon,
  label,
  count,
  extra,
  onDrop,
  dropCollectionId,
  isDropTarget,
}: {
  v: View;
  currentView: View;
  onSelect: (v: View) => void;
  icon: React.ReactNode;
  label: string;
  count?: number;
  extra?: React.ReactNode;
  onDrop?: (e: React.DragEvent) => void;
  dropCollectionId?: number;
  isDropTarget?: boolean;
}) {
  return (
    <div
      data-collection-drop={dropCollectionId}
      className={clsx(
        "group flex h-7 cursor-default items-center gap-2 rounded-md px-2 text-[13px] transition-colors",
        isDropTarget
          ? "ring-2 ring-accent bg-accent-soft text-accent font-medium"
          : sameView(currentView, v)
            ? "bg-accent-soft text-accent font-medium"
            : "hover:bg-line/40",
      )}
      onClick={() => onSelect(v)}
      onDragOver={onDrop ? (e) => e.preventDefault() : undefined}
      onDrop={onDrop}
    >
      <span className="shrink-0 opacity-80">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {extra}
      {count != null && <span className="text-[11px] text-muted">{count}</span>}
    </div>
  );
}

export function LibrarySidebar() {
  const { view, setView, selected } = useLibraryUi();
  const overCollectionId = useInternalDrag((s) => s.overCollectionId);
  const { data: collections = [] } = useCollections();
  const { data: tags = [] } = useTags();
  const { data: projects = [] } = useProjects();
  const { data: usage = [] } = useItemsUsageSummary();
  const usageByProject = useMemo(() => {
    const m = new Map<number, number>();
    for (const u of usage) {
      for (const pid of u.projectIds) {
        m.set(pid, (m.get(pid) ?? 0) + 1);
      }
    }
    return m;
  }, [usage]);
  const refresh = useRefreshLibrary();
  const [newName, setNewName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const submittingCreate = useRef(false);
  const submittingRename = useRef(false);

  async function createCollection() {
    if (submittingCreate.current) return;
    const name = newName?.trim();
    setNewName(null);
    if (!name) return;
    submittingCreate.current = true;
    try {
      const id = await api.createCollection(name);
      if (selected.length) await api.addToCollection(id, selected);
      await refresh();
      setView({ kind: "collection", id });
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      submittingCreate.current = false;
    }
  }

  async function rename() {
    if (submittingRename.current || !renaming) return;
    const { id, name } = renaming;
    setRenaming(null);
    if (!name.trim()) return;
    submittingRename.current = true;
    try {
      await api.renameCollection(id, name);
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      submittingRename.current = false;
    }
  }

  async function remove(id: number, name: string) {
    if (!window.confirm(`Delete collection "${name}"? Items stay in your library.`)) return;
    try {
      await api.deleteCollection(id);
      if (view.kind === "collection" && view.id === id) setView({ kind: "all" });
      await refresh();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  // Accept item drags from the table onto collections (HTML5 fallback alongside pointer drag).
  async function dropOn(collectionId: number, e: React.DragEvent) {
    e.preventDefault();
    const raw = e.dataTransfer.getData("application/x-prr-items");
    if (!raw) return;
    try {
      const ids: number[] = JSON.parse(raw);
      await api.addToCollection(collectionId, ids);
      await refresh();
      toast.success(`Added ${ids.length} item${ids.length > 1 ? "s" : ""} to collection`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  return (
    <aside className="flex w-56 shrink-0 flex-col overflow-y-auto border-r border-line bg-sunken/60 px-2 py-3">
      <SidebarRow currentView={view} onSelect={setView} v={{ kind: "all" }} icon={<LibraryIcon size={14} />} label="All items" />
      <SidebarRow currentView={view} onSelect={setView} v={{ kind: "unfiled" }} icon={<Inbox size={14} />} label="Unfiled" />

      <Heading>Reading</Heading>
      <SidebarRow currentView={view} onSelect={setView} v={{ kind: "status", status: "unread" }} icon={<Circle size={14} />} label="To read" />
      <SidebarRow
        currentView={view}
        onSelect={setView}
        v={{ kind: "status", status: "reading" }}
        icon={<CircleDot size={14} />}
        label="Reading"
      />
      <SidebarRow
        currentView={view}
        onSelect={setView}
        v={{ kind: "status", status: "read" }}
        icon={<BookOpenCheck size={14} />}
        label="Read"
      />

      {projects.length > 0 && (
        <>
          <Heading>Used in writing</Heading>
          <SidebarRow
            currentView={view}
            onSelect={setView}
            v={{ kind: "used" }}
            icon={<Link2 size={14} />}
            label="Cited / linked papers"
            count={usage.length}
          />
          {projects.map((p) => (
            <SidebarRow
              key={p.id}
              currentView={view}
              onSelect={setView}
              v={{ kind: "project", id: p.id }}
              icon={<PenLine size={13} />}
              label={p.title}
              count={usageByProject.get(p.id) ?? 0}
            />
          ))}
        </>
      )}

      <Heading
        action={
          <button
            title="New collection"
            className="text-muted hover:text-ink"
            onClick={() => setNewName("")}
          >
            <FolderPlus size={13} />
          </button>
        }
      >
        Collections
      </Heading>
      {collections.map((c) =>
        renaming?.id === c.id ? (
          <input
            key={c.id}
            autoFocus
            className="mb-0.5 h-7 w-full rounded-md border border-accent bg-panel px-2 text-[13px] outline-none"
            value={renaming.name}
            onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
            onBlur={rename}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void rename();
              }
              if (e.key === "Escape") setRenaming(null);
            }}
          />
        ) : (
          <SidebarRow
            key={c.id}
            currentView={view}
            onSelect={setView}
            v={{ kind: "collection", id: c.id }}
            icon={<Folder size={14} />}
            label={c.name}
            count={c.count}
            dropCollectionId={c.id}
            isDropTarget={overCollectionId === c.id}
            onDrop={(e) => dropOn(c.id, e)}
            extra={
              <span className="hidden gap-1 group-hover:flex">
                <button
                  title="Rename"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRenaming({ id: c.id, name: c.name });
                  }}
                  className="text-muted hover:text-ink"
                >
                  <Pencil size={11} />
                </button>
                <button
                  title="Delete collection"
                  onClick={(e) => {
                    e.stopPropagation();
                    void remove(c.id, c.name);
                  }}
                  className="text-muted hover:text-danger"
                >
                  <Trash2 size={11} />
                </button>
              </span>
            }
          />
        ),
      )}
      {newName !== null && (
        <input
          autoFocus
          placeholder="Collection name"
          className="h-7 w-full rounded-md border border-accent bg-panel px-2 text-[13px] outline-none"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          onBlur={createCollection}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void createCollection();
            }
            if (e.key === "Escape") setNewName(null);
          }}
        />
      )}
      {collections.length === 0 && newName === null && (
        <p className="px-2 text-[12px] text-muted">
          Group papers by project, chapter or course.
        </p>
      )}

      {tags.length > 0 && <Heading>Tags</Heading>}
      {tags.map((t) => (
        <SidebarRow
          key={t.id}
          currentView={view}
          onSelect={setView}
          v={{ kind: "tag", name: t.name }}
          icon={<Hash size={14} />}
          label={t.name}
          count={t.count}
        />
      ))}

      <div className="flex-1" />
      <div className="mt-4 flex items-center gap-1.5 px-2 text-[11px] text-muted">
        <BookMarked size={12} /> Local library · syncs via your cloud folder
      </div>
    </aside>
  );
}

function Heading({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-1 mt-4 flex items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
      {children}
      {action}
    </div>
  );
}
