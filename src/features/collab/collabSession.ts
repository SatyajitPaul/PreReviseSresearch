import type { Extension } from "@codemirror/state";
import { yCollab } from "y-codemirror.next";
import { Awareness } from "y-protocols/awareness";
import * as Y from "yjs";
import {
  type CollabConnectionState,
  type CollabPeerInfo,
  deriveRoomId,
  REMOTE_ORIGIN,
  WebRtcYjsProvider,
} from "./webrtcProvider";

export { deriveRoomId, type CollabConnectionState, type CollabPeerInfo };

export const PEER_COLORS = [
  "#2563eb",
  "#7c3aed",
  "#059669",
  "#d97706",
  "#db2777",
  "#0891b2",
] as const;

const FILE_PREFIX = "file:";

/**
 * Picks a deterministic cursor/avatar color for a collaborator login.
 */
export function pickPeerColor(login: string): string {
  const normalized = login.trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = (hash >>> 0) % PEER_COLORS.length;
  return PEER_COLORS[index];
}

function generatePeerId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function cleanLogin(login: string): string {
  return login.trim().replace(/^@+/, "");
}

interface AwarenessUserState {
  peerId?: string;
  name?: string;
  login?: string;
  color?: string;
  colorLight?: string;
  activeFile?: string;
}

export interface CollabSessionOptions {
  roomId: string;
  signalingUrl: string;
  self: {
    peerId?: string;
    name: string;
    login: string;
    color?: string;
    activeFile?: string;
  };
  authToken?: string;
  repo?: string;
  onStatus?: (status: CollabConnectionState) => void;
  onPeersChange?: (peers: CollabPeerInfo[]) => void;
  onError?: (message: string) => void;
  /** Skip attaching WebRTC/BroadcastChannel transport (for offline CRDT testing). */
  offline?: boolean;
  /** Enable same-device BroadcastChannel alongside WebRTC (default: true). */
  enableBroadcastChannel?: boolean;
}

/**
 * Multi-file Yjs CRDT collaboration session manager.
 *
 * Designed to be dynamically `import()`ed so Yjs, y-codemirror.next, and WebRTC
 * remain in their own lazy chunk until the user starts a live session.
 */
export class CollabSession {
  public readonly roomId: string;
  public readonly doc: Y.Doc;
  public readonly awareness: Awareness;
  public readonly self: CollabPeerInfo;

  private provider: WebRtcYjsProvider | null = null;
  private status: CollabConnectionState = "disconnected";
  private destroyed = false;

  private readonly hydrated = new Set<string>();
  private readonly undoManagers = new Map<string, Y.UndoManager>();
  private readonly fileUpdateListeners = new Set<(path: string, content: string) => void>();
  private readonly peerChangeListeners = new Set<(peers: CollabPeerInfo[]) => void>();
  private readonly seenCoAuthors = new Map<string, { name: string; login: string }>();

  private readonly onStatusCallback?: (status: CollabConnectionState) => void;
  private readonly handleAfterTransaction: (tr: Y.Transaction) => void;
  private readonly handleAwarenessChange: () => void;

  constructor(options: CollabSessionOptions) {
    this.roomId = options.roomId;
    this.onStatusCallback = options.onStatus;

    const normalizedLogin = cleanLogin(options.self.login);
    const displayName = options.self.name.trim() || normalizedLogin || "Author";
    const color = options.self.color || pickPeerColor(normalizedLogin || displayName);

    this.self = {
      peerId: options.self.peerId?.trim() || generatePeerId(),
      name: displayName,
      login: normalizedLogin,
      color,
      activeFile: options.self.activeFile,
    };

    this.doc = new Y.Doc();
    this.awareness = new Awareness(this.doc);

    this.awareness.setLocalStateField("user", {
      peerId: this.self.peerId,
      name: this.self.name,
      login: this.self.login,
      color: this.self.color,
      colorLight: `${this.self.color}33`,
      activeFile: this.self.activeFile,
    } satisfies AwarenessUserState);

    if (options.onPeersChange) {
      this.peerChangeListeners.add(options.onPeersChange);
    }

    this.handleAfterTransaction = (tr: Y.Transaction) => {
      if (this.destroyed) return;
      const isRemote = !tr.local || tr.origin === REMOTE_ORIGIN;
      if (!isRemote || (tr.changed.size === 0 && tr.changedParentTypes.size === 0)) return;

      const updatedPaths: string[] = [];
      for (const [key, sharedType] of this.doc.share.entries()) {
        if (!key.startsWith(FILE_PREFIX)) continue;
        if (!tr.changed.has(sharedType) && !tr.changedParentTypes.has(sharedType)) continue;
        updatedPaths.push(key.slice(FILE_PREFIX.length));
      }

      for (const path of updatedPaths) {
        const yText = this.doc.getText(`${FILE_PREFIX}${path}`);
        if (yText.length > 0) {
          this.hydrated.add(path);
        }
        const content = yText.toString();
        for (const cb of this.fileUpdateListeners) {
          cb(path, content);
        }
      }
    };

    this.handleAwarenessChange = () => {
      if (this.destroyed) return;
      this.harvestCoAuthors();
      const peers = this.getOnlinePeers();
      for (const cb of this.peerChangeListeners) {
        cb(peers);
      }
    };

    this.doc.on("afterTransaction", this.handleAfterTransaction);
    this.awareness.on("change", this.handleAwarenessChange);

    if (!options.offline) {
      const signalingUrl = options.signalingUrl.trim();
      if (signalingUrl.length === 0) {
        options.onError?.("Collaboration signaling URL is not configured.");
      } else {
        this.provider = new WebRtcYjsProvider({
          roomId: options.roomId,
          signalingUrl,
          doc: this.doc,
          awareness: this.awareness,
          self: this.self,
          authToken: options.authToken,
          repo: options.repo,
          enableBroadcastChannel: options.enableBroadcastChannel,
          onStatus: (next) => {
            this.status = next;
            this.onStatusCallback?.(next);
          },
          onError: options.onError,
        });
        this.status = this.provider.getStatus();
      }
    }
  }

  public getStatus(): CollabConnectionState {
    return this.status;
  }

  /**
   * Returns the shared `Y.Text` for `path`, hydrating it with `diskContent` ONLY if the
   * collaborative document has no text for `path` yet and has not already been hydrated.
   * This prevents joining an active room from overwriting or duplicating remote state.
   */
  public hydrateFile(path: string, diskContent: string): Y.Text {
    const yText = this.doc.getText(`${FILE_PREFIX}${path}`);
    if (yText.length === 0 && diskContent.length > 0 && !this.hydrated.has(path)) {
      this.doc.transact(() => {
        if (yText.length === 0) {
          yText.insert(0, diskContent);
        }
      }, "hydrate");
    }
    this.hydrated.add(path);
    return yText;
  }

  /**
   * Returns the current merged plain text of `path` from the CRDT document.
   */
  public getFileContent(path: string): string {
    return this.doc.getText(`${FILE_PREFIX}${path}`).toString();
  }

  /**
   * Returns the list of file paths currently present in the shared CRDT document.
   */
  public getSyncedFilePaths(): string[] {
    const paths: string[] = [];
    for (const key of this.doc.share.keys()) {
      if (key.startsWith(FILE_PREFIX)) {
        paths.push(key.slice(FILE_PREFIX.length));
      }
    }
    return paths;
  }

  /**
   * Builds the CodeMirror 6 `yCollab` extension for `path`, reusing a per-file `Y.UndoManager`.
   */
  public extensionForFile(path: string): Extension {
    const yText = this.doc.getText(`${FILE_PREFIX}${path}`);
    let undoManager = this.undoManagers.get(path);
    if (!undoManager) {
      undoManager = new Y.UndoManager(yText);
      this.undoManagers.set(path, undoManager);
    }
    return yCollab(yText, this.awareness, { undoManager });
  }

  /**
   * Publishes the user's currently open file path to peers via Awareness.
   */
  public setActiveFile(path: string | null): void {
    const nextFile = path ?? undefined;
    this.self.activeFile = nextFile;
    const current = (this.awareness.getLocalState()?.user ?? {}) as AwarenessUserState;
    this.awareness.setLocalStateField("user", {
      ...current,
      peerId: this.self.peerId,
      name: this.self.name,
      login: this.self.login,
      color: this.self.color,
      colorLight: `${this.self.color}33`,
      activeFile: nextFile,
    } satisfies AwarenessUserState);
  }

  /**
   * Extracts all currently online peers (local + remote) from Awareness state.
   */
  public getOnlinePeers(): CollabPeerInfo[] {
    const byPeerId = new Map<string, CollabPeerInfo>();

    for (const [clientId, state] of this.awareness.getStates().entries()) {
      const user = state?.user as AwarenessUserState | undefined;
      if (!user) continue;
      const peerId = user.peerId?.trim() || `client-${clientId}`;
      const login = cleanLogin(user.login ?? "");
      const name = user.name?.trim() || login || "Co-author";
      const color = user.color || pickPeerColor(login || name);
      byPeerId.set(peerId, {
        peerId,
        name,
        login,
        color,
        activeFile: user.activeFile,
      });
    }

    return Array.from(byPeerId.values());
  }

  /**
   * Returns deduplicated GitHub `Co-authored-by:` commit trailers for every remote peer
   * who connected during this session (excluding self).
   */
  public getCoAuthorTrailers(): string[] {
    this.harvestCoAuthors();
    const trailers: string[] = [];
    for (const entry of this.seenCoAuthors.values()) {
      trailers.push(
        `Co-authored-by: ${entry.name} <${entry.login}@users.noreply.github.com>`,
      );
    }
    return trailers.sort();
  }

  /**
   * Subscribes to remote file content changes so the host workspace can mirror merged edits
   * to disk (e.g., for local Tectonic LaTeX compilation).
   */
  public onFileUpdate(cb: (path: string, content: string) => void): () => void {
    this.fileUpdateListeners.add(cb);
    return () => {
      this.fileUpdateListeners.delete(cb);
    };
  }

  /**
   * Subscribes to online peer list changes.
   */
  public onPeersChange(cb: (peers: CollabPeerInfo[]) => void): () => void {
    this.peerChangeListeners.add(cb);
    return () => {
      this.peerChangeListeners.delete(cb);
    };
  }

  /**
   * Tears down network provider, undo managers, awareness, and the underlying `Y.Doc`.
   */
  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    this.doc.off("afterTransaction", this.handleAfterTransaction);
    this.awareness.off("change", this.handleAwarenessChange);

    this.provider?.destroy();
    this.provider = null;

    for (const um of this.undoManagers.values()) {
      um.destroy();
    }
    this.undoManagers.clear();

    this.fileUpdateListeners.clear();
    this.peerChangeListeners.clear();

    this.awareness.destroy();
    this.doc.destroy();
    this.status = "disconnected";
  }

  private harvestCoAuthors(): void {
    const selfLoginLower = this.self.login.toLowerCase();

    for (const [clientId, state] of this.awareness.getStates().entries()) {
      if (clientId === this.doc.clientID) continue;
      const user = state?.user as AwarenessUserState | undefined;
      if (!user) continue;

      if (user.peerId && user.peerId === this.self.peerId) continue;

      const login = cleanLogin(user.login ?? "");
      if (!login) continue;

      const loginKey = login.toLowerCase();
      if (selfLoginLower && loginKey === selfLoginLower) continue;

      const name = user.name?.trim() || login;
      this.seenCoAuthors.set(loginKey, { name, login });
    }
  }
}
