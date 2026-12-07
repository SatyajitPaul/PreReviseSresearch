import clsx from "clsx";
import { GitCommitHorizontal, Loader2, LogOut, Radio, UserPlus } from "lucide-react";
import { Button } from "@/components/ui";
import type { CollabConnectionState, CollabPeerInfo } from "@/features/collab/webrtcProvider";
import { getFeatureAccess } from "@/lib/entitlements";
import type { Project } from "@/lib/types";

export interface LiveCollabBarProps {
  project: Project;
  activeFile: string | null;
  active: boolean;
  status: CollabConnectionState;
  peers: CollabPeerInfo[];
  savingCheckpoint: boolean;
  onToggleLive: () => void;
  onSaveCheckpoint: () => void;
  onOpenShare: () => void;
}

function peerInitials(peer: CollabPeerInfo): string {
  const source = (peer.name || peer.login || "?").trim().replace(/^@+/, "");
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function peerTooltip(peer: CollabPeerInfo, activeFile: string | null): string {
  const handle = peer.login ? ` (@${peer.login})` : "";
  if (!peer.activeFile) {
    return `${peer.name}${handle}`;
  }
  const sameFile = activeFile && peer.activeFile === activeFile ? " · Same file" : "";
  return `${peer.name}${handle} · Editing ${peer.activeFile}${sameFile}`;
}

export function LiveCollabBar({
  project,
  activeFile,
  active,
  status,
  peers,
  savingCheckpoint,
  onToggleLive,
  onSaveCheckpoint,
  onOpenShare,
}: LiveCollabBarProps) {
  const access = getFeatureAccess();
  const isLinked = Boolean(project.githubOwner && project.githubRepo);
  const badgeText = access.liveCollabBadge;

  if (!active) {
    const title = badgeText
      ? `Edit together in real time (Google Docs-style · ${badgeText})`
      : "Edit together in real time (Google Docs-style)";

    return (
      <Button
        size="sm"
        variant="ghost"
        onClick={access.liveP2pCollab ? onToggleLive : onOpenShare}
        title={title}
      >
        <Radio size={13} />
        <span>Live</span>
        {badgeText && (
          <span
            className="hidden xl:inline-flex items-center rounded-full bg-accent/12 px-1.5 py-0.5 text-[10px] font-medium leading-none text-accent"
            title={badgeText}
          >
            {badgeText}
          </span>
        )}
      </Button>
    );
  }

  const peerCount = Math.max(peers.length, 1);
  const visiblePeers = peers.slice(0, 4);
  const overflowCount = Math.max(0, peers.length - visiblePeers.length);

  const statusLabel =
    status === "connected"
      ? `Live · ${peerCount} editing`
      : status === "solo"
        ? "Live · Waiting…"
        : status === "connecting"
          ? "Live · Connecting…"
          : "Live · Offline";

  const dotClass =
    status === "connected"
      ? "bg-emerald-500 animate-pulse"
      : status === "solo" || status === "connecting"
        ? "bg-amber-500 animate-pulse"
        : "bg-muted";

  const saveTitle = isLinked
    ? `Save everyone's live edits as a version on GitHub (${project.githubOwner}/${project.githubRepo})`
    : "Save a version of your live edits";

  const inviteTitle = isLinked
    ? `Invite co-authors to ${project.githubOwner}/${project.githubRepo}`
    : "Link to GitHub & invite co-authors";

  return (
    <div
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-line bg-panel px-1.5 text-xs"
      title={badgeText ? `Live P2P Collaboration · ${badgeText}` : "Live P2P Collaboration"}
    >
      <span className="inline-flex items-center gap-1.5 pl-0.5 font-medium text-ink whitespace-nowrap">
        <span className={clsx("h-2 w-2 rounded-full shrink-0", dotClass)} aria-hidden="true" />
        <span>{statusLabel}</span>
      </span>

      {visiblePeers.length > 0 && (
        <div className="flex items-center -space-x-1 pl-0.5">
          {visiblePeers.map((peer) => {
            const onSameFile = Boolean(activeFile && peer.activeFile === activeFile);
            return (
              <span
                key={peer.peerId}
                title={peerTooltip(peer, activeFile)}
                style={{ backgroundColor: peer.color }}
                className={clsx(
                  "inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-semibold text-white select-none ring-2",
                  onSameFile ? "ring-accent" : "ring-panel",
                )}
              >
                {peerInitials(peer)}
              </span>
            );
          })}
          {overflowCount > 0 && (
            <span
              title={`${overflowCount} more co-author${overflowCount === 1 ? "" : "s"} online`}
              className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-sunken px-1 text-[10px] font-medium text-muted ring-2 ring-panel"
            >
              +{overflowCount}
            </span>
          )}
        </div>
      )}

      {status === "solo" && (
        <button
          type="button"
          onClick={onOpenShare}
          title={inviteTitle}
          className="inline-flex h-5 items-center gap-1 rounded px-1 text-[11px] text-muted hover:bg-sunken hover:text-ink transition-colors"
        >
          <UserPlus size={11} />
          <span className="hidden lg:inline">Invite</span>
        </button>
      )}

      <span className="h-3.5 w-px bg-line" aria-hidden="true" />

      <Button
        size="sm"
        variant="primary"
        disabled={savingCheckpoint}
        onClick={onSaveCheckpoint}
        title={saveTitle}
        className="!h-5 !px-2 !text-[11px]"
      >
        {savingCheckpoint ? (
          <Loader2 size={11} className="animate-spin" />
        ) : (
          <GitCommitHorizontal size={11} />
        )}
        <span>Save Version</span>
      </Button>

      <Button
        size="sm"
        variant="ghost"
        onClick={onToggleLive}
        title={isLinked ? "Leave live editing and save latest edits to GitHub" : "Leave live editing"}
        className="!h-5 !px-1.5 !text-[11px]"
      >
        <LogOut size={11} />
        <span>Leave</span>
      </Button>
    </div>
  );
}
