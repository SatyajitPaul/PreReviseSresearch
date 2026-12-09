import clsx from "clsx";
import {
  ChevronDown,
  ChevronRight,
  File,
  FileCode2,
  FilePlus2,
  FolderPlus,
  Folder,
  Image as ImageIcon,
  BookText,
  Pencil,
  Trash2,
  Upload,
  Star,
  LibraryBig,
} from "lucide-react";
import { memo, useMemo, useState } from "react";
import type { FileEntry } from "@/lib/types";

interface Node {
  name: string;
  path: string;
  isDir: boolean;
  children: Node[];
}

function buildTree(entries: FileEntry[]): Node[] {
  const root: Node = { name: "", path: "", isDir: true, children: [] };
  const byPath = new Map<string, Node>([["", root]]);
  for (const e of [...entries].sort((a, b) => a.path.split("/").length - b.path.split("/").length)) {
    const parts = e.path.split("/");
    const parentPath = parts.slice(0, -1).join("/");
    const parent = byPath.get(parentPath) ?? root;
    const node: Node = { name: parts[parts.length - 1], path: e.path, isDir: e.isDir, children: [] };
    parent.children.push(node);
    byPath.set(e.path, node);
  }
  const sort = (n: Node) => {
    n.children.sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name) : a.isDir ? -1 : 1));
    n.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

function iconFor(n: Node) {
  if (n.isDir) return <Folder size={14} />;
  if (/\.(png|jpe?g|gif|svg|eps|pdf)$/i.test(n.name)) return <ImageIcon size={14} />;
  if (n.name.endsWith(".bib")) return <BookText size={14} />;
  if (/\.(tex|sty|cls|bst)$/.test(n.name)) return <FileCode2 size={14} />;
  return <File size={14} />;
}

export const FileTree = memo(function FileTree({
  entries,
  active,
  mainFile,
  dirty,
  onOpen,
  onCreate,
  onRename,
  onDelete,
  onImport,
  onImportBib,
  onSetMain,
}: {
  entries: FileEntry[];
  active: string | null;
  mainFile: string;
  dirty: Record<string, boolean>;
  onOpen: (path: string) => void;
  onCreate: (path: string, isDir: boolean) => void;
  onRename: (from: string, to: string) => void;
  onDelete: (path: string, isDir: boolean) => void;
  onImport: (destDir: string) => void;
  onImportBib: (path: string) => void;
  onSetMain: (path: string) => void;
}) {
  const tree = useMemo(() => buildTree(entries), [entries]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<
    { mode: "new-file" | "new-dir"; parent: string } | { mode: "rename"; path: string } | null
  >(null);
  const [value, setValue] = useState("");

  function commit() {
    const v = value.trim().replace(/^\/+/, "");
    const e = editing;
    setEditing(null);
    setValue("");
    if (!e || !v) return;
    if (e.mode === "rename") {
      const parent = e.path.split("/").slice(0, -1).join("/");
      const to = parent ? `${parent}/${v}` : v;
      if (to !== e.path) onRename(e.path, to);
    } else {
      const path = e.parent ? `${e.parent}/${v}` : v;
      onCreate(e.mode === "new-file" && !v.includes(".") ? `${path}.tex` : path, e.mode === "new-dir");
    }
  }

  const input = (depth: number) => (
    <input
      autoFocus
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          setEditing(null);
          setValue("");
        }
      }}
      placeholder={editing?.mode === "new-dir" ? "folder name" : "file.tex"}
      className="my-0.5 h-6 w-[calc(100%-8px)] rounded border border-accent bg-panel px-1.5 text-[12px] outline-none"
      style={{ marginLeft: 8 + depth * 12 }}
    />
  );

  const render = (nodes: Node[], depth: number): React.ReactNode =>
    nodes.map((n) => {
      const isCollapsed = collapsed[n.path];
      if (editing?.mode === "rename" && editing.path === n.path) return <div key={n.path}>{input(depth)}</div>;
      return (
        <div key={n.path}>
          <div
            className={clsx(
              "group flex h-6 cursor-default items-center gap-1.5 rounded pr-1 text-[12.5px]",
              active === n.path ? "bg-accent-soft text-accent" : "hover:bg-line/40",
            )}
            style={{ paddingLeft: 6 + depth * 12 }}
            onClick={() =>
              n.isDir ? setCollapsed((c) => ({ ...c, [n.path]: !c[n.path] })) : onOpen(n.path)
            }
          >
            <span className="w-3 shrink-0 text-muted">
              {n.isDir && (isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />)}
            </span>
            <span className="shrink-0 text-muted">{iconFor(n)}</span>
            <span className="flex-1 truncate">
              {n.name}
              {dirty[n.path] && <span className="ml-1 text-accent">•</span>}
            </span>
            {n.path === mainFile && (
              <Star size={11} className="shrink-0 text-warn" fill="currentColor" aria-label="Main file" />
            )}
            <span className="hidden shrink-0 gap-0.5 group-hover:flex">
              {n.isDir ? (
                <>
                  <TinyBtn title="New file here" onClick={() => setEditing({ mode: "new-file", parent: n.path })}>
                    <FilePlus2 size={11} />
                  </TinyBtn>
                  <TinyBtn title="Add files here" onClick={() => onImport(n.path)}>
                    <Upload size={11} />
                  </TinyBtn>
                </>
              ) : n.name.endsWith(".bib") ? (
                <TinyBtn title="Add these entries to my library" onClick={() => onImportBib(n.path)}>
                  <LibraryBig size={11} />
                </TinyBtn>
              ) : (
                n.name.endsWith(".tex") &&
                n.path !== mainFile && (
                  <TinyBtn title="Set as main file" onClick={() => onSetMain(n.path)}>
                    <Star size={11} />
                  </TinyBtn>
                )
              )}
              <TinyBtn
                title="Rename"
                onClick={() => {
                  setValue(n.name);
                  setEditing({ mode: "rename", path: n.path });
                }}
              >
                <Pencil size={11} />
              </TinyBtn>
              {n.path !== mainFile && (
                <TinyBtn title="Delete" danger onClick={() => onDelete(n.path, n.isDir)}>
                  <Trash2 size={11} />
                </TinyBtn>
              )}
            </span>
          </div>
          {n.isDir && !isCollapsed && (
            <>
              {render(n.children, depth + 1)}
              {editing && editing.mode !== "rename" && editing.parent === n.path && input(depth + 1)}
            </>
          )}
        </div>
      );
    });

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-8 shrink-0 items-center justify-between px-2 text-[11px] font-semibold uppercase tracking-wide text-muted">
        Files
        <span className="flex gap-0.5">
          <TinyBtn title="New file" onClick={() => setEditing({ mode: "new-file", parent: "" })}>
            <FilePlus2 size={13} />
          </TinyBtn>
          <TinyBtn title="New folder" onClick={() => setEditing({ mode: "new-dir", parent: "" })}>
            <FolderPlus size={13} />
          </TinyBtn>
          <TinyBtn title="Add files (figures, .bib, .sty…)" onClick={() => onImport("")}>
            <Upload size={13} />
          </TinyBtn>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {render(tree, 0)}
        {editing && editing.mode !== "rename" && editing.parent === "" && input(0)}
      </div>
    </div>
  );
});

function TinyBtn(props: { title: string; onClick: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      title={props.title}
      aria-label={props.title}
      onClick={(e) => {
        e.stopPropagation();
        props.onClick();
      }}
      className={clsx(
        "flex h-5 w-5 items-center justify-center rounded text-muted",
        props.danger ? "hover:text-danger" : "hover:bg-line/60 hover:text-ink",
      )}
    >
      {props.children}
    </button>
  );
}
