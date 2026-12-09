import {
  type Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from "y-protocols/awareness";
import * as Y from "yjs";

export interface CollabPeerInfo {
  peerId: string;
  name: string;
  login: string;
  color: string;
  activeFile?: string;
}

export type CollabConnectionState = "connecting" | "solo" | "connected" | "disconnected";

export interface WebRtcYjsProviderOptions {
  roomId: string;
  signalingUrl: string;
  doc: Y.Doc;
  awareness: Awareness;
  self: CollabPeerInfo;
  authToken?: string;
  repo?: string;
  onStatus?: (s: CollabConnectionState) => void;
  onError?: (msg: string) => void;
  /** Also attach a same-device BroadcastChannel alongside WebRTC (default: true). */
  enableBroadcastChannel?: boolean;
}

/** Transaction / awareness origin tag for updates received from remote peers. */
export const REMOTE_ORIGIN = "collab-remote";

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.cloudflare.com:3478" },
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

// Wire-compatible message tags matching standard y-protocols framing.
const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const MSG_QUERY_AWARENESS = 2;

const SYNC_STEP1 = 0;
const SYNC_STEP2 = 1;
const SYNC_UPDATE = 2;

const WS_KEEPALIVE_MS = 25_000;
const WS_RECONNECT_BASE_MS = 1_500;
const WS_RECONNECT_MAX_MS = 15_000;

/**
 * Derives a deterministic, URL-safe room slug for a GitHub-backed paper.
 */
export function deriveRoomId(owner: string, repo: string, branch: string): string {
  const raw = `gh-${owner}-${repo}-${branch}`.toLowerCase();
  return raw
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

// ---------- Lightweight lib0-compatible binary codec ----------

function writeVarUint(out: number[], value: number): void {
  let num = value >>> 0;
  while (num > 0x7f) {
    out.push(0x80 | (num & 0x7f));
    num = Math.floor(num / 128);
  }
  out.push(num & 0x7f);
}

function writeVarUint8Array(out: number[], data: Uint8Array): void {
  writeVarUint(out, data.byteLength);
  for (let i = 0; i < data.byteLength; i++) {
    out.push(data[i]);
  }
}

interface ByteReader {
  buf: Uint8Array;
  pos: number;
}

function readVarUint(reader: ByteReader): number {
  let num = 0;
  let mult = 1;
  while (reader.pos < reader.buf.byteLength) {
    const byte = reader.buf[reader.pos++];
    num += (byte & 0x7f) * mult;
    if (byte < 0x80) {
      return num;
    }
    mult *= 128;
  }
  throw new Error("Unexpected EOF while reading varUint");
}

function readVarUint8Array(reader: ByteReader): Uint8Array {
  const len = readVarUint(reader);
  if (reader.pos + len > reader.buf.byteLength) {
    throw new Error("Unexpected EOF while reading varUint8Array");
  }
  const slice = reader.buf.subarray(reader.pos, reader.pos + len);
  reader.pos += len;
  return slice;
}

export function encodeSyncStep1Frame(doc: Y.Doc): Uint8Array {
  const out: number[] = [];
  writeVarUint(out, MSG_SYNC);
  writeVarUint(out, SYNC_STEP1);
  writeVarUint8Array(out, Y.encodeStateVector(doc));
  return new Uint8Array(out);
}

export function encodeSyncStep2Frame(doc: Y.Doc, remoteStateVector?: Uint8Array): Uint8Array {
  const out: number[] = [];
  writeVarUint(out, MSG_SYNC);
  writeVarUint(out, SYNC_STEP2);
  writeVarUint8Array(out, Y.encodeStateAsUpdate(doc, remoteStateVector));
  return new Uint8Array(out);
}

export function encodeUpdateFrame(update: Uint8Array): Uint8Array {
  const out: number[] = [];
  writeVarUint(out, MSG_SYNC);
  writeVarUint(out, SYNC_UPDATE);
  writeVarUint8Array(out, update);
  return new Uint8Array(out);
}

export function encodeAwarenessFrame(awareness: Awareness, clients: number[]): Uint8Array {
  const out: number[] = [];
  writeVarUint(out, MSG_AWARENESS);
  writeVarUint8Array(out, encodeAwarenessUpdate(awareness, clients));
  return new Uint8Array(out);
}

export function encodeQueryAwarenessFrame(): Uint8Array {
  return new Uint8Array([MSG_QUERY_AWARENESS]);
}

/**
 * Decodes and applies one framed Yjs sync/awareness message.
 * Returns an optional binary reply frame that should be sent back to the sender.
 */
export function processBinaryFrame(
  data: Uint8Array,
  doc: Y.Doc,
  awareness: Awareness,
  origin: unknown = REMOTE_ORIGIN,
): { reply: Uint8Array | null; touchedAwarenessClients: number[] } {
  if (data.byteLength === 0) {
    return { reply: null, touchedAwarenessClients: [] };
  }
  const reader: ByteReader = { buf: data, pos: 0 };
  const msgType = readVarUint(reader);

  if (msgType === MSG_SYNC) {
    const syncType = readVarUint(reader);
    if (syncType === SYNC_STEP1) {
      const remoteSv = readVarUint8Array(reader);
      return {
        reply: encodeSyncStep2Frame(doc, remoteSv),
        touchedAwarenessClients: [],
      };
    }
    if (syncType === SYNC_STEP2 || syncType === SYNC_UPDATE) {
      const update = readVarUint8Array(reader);
      Y.applyUpdate(doc, update, origin);
      return { reply: null, touchedAwarenessClients: [] };
    }
    return { reply: null, touchedAwarenessClients: [] };
  }

  if (msgType === MSG_AWARENESS) {
    const payload = readVarUint8Array(reader);
    const before = new Set(awareness.getStates().keys());
    applyAwarenessUpdate(awareness, payload, origin);
    const after = Array.from(awareness.getStates().keys()).filter(
      (id) => id !== doc.clientID && !before.has(id),
    );
    return { reply: null, touchedAwarenessClients: after };
  }

  if (msgType === MSG_QUERY_AWARENESS) {
    const clients = Array.from(awareness.getStates().keys());
    if (clients.length === 0) {
      return { reply: null, touchedAwarenessClients: [] };
    }
    return {
      reply: encodeAwarenessFrame(awareness, clients),
      touchedAwarenessClients: [],
    };
  }

  return { reply: null, touchedAwarenessClients: [] };
}

// ---------- Signaling protocol types ----------

interface SignalPayload {
  type: "offer" | "answer" | "candidate" | "ice-candidate";
  sdp?: string;
  candidate?: RTCIceCandidateInit | null;
}

type InboundSignalingMessage =
  | {
      type: "peers" | "welcome";
      peers?: Array<CollabPeerInfo | string>;
      iceServers?: RTCIceServer[];
    }
  | {
      type: "peer-joined";
      peer?: CollabPeerInfo;
      peerId?: string;
      iceServers?: RTCIceServer[];
    }
  | {
      type: "peer-left";
      peerId?: string;
      peer?: CollabPeerInfo;
    }
  | {
      type: "signal";
      from?: string;
      to?: string;
      payload?: SignalPayload;
      data?: SignalPayload;
      sdp?: RTCSessionDescriptionInit;
      candidate?: RTCIceCandidateInit;
    }
  | {
      type: "ice-servers";
      iceServers?: RTCIceServer[];
    }
  | {
      type: "pong";
    }
  | {
      type: "error";
      message?: string;
      error?: string;
    };

interface BroadcastEnvelope {
  kind: "hello" | "bye" | "frame";
  peerId: string;
  clientId?: number;
  frame?: Uint8Array;
}

interface PeerLink {
  remotePeerId: string;
  pc: RTCPeerConnection;
  dc: RTCDataChannel | null;
  pendingCandidates: RTCIceCandidateInit[];
  awarenessClientIds: Set<number>;
}

function normalizeWsBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (trimmed.startsWith("https://")) {
    return `wss://${trimmed.slice("https://".length)}`;
  }
  if (trimmed.startsWith("http://")) {
    return `ws://${trimmed.slice("http://".length)}`;
  }
  return trimmed;
}

function mergeIceServers(extra?: RTCIceServer[]): RTCIceServer[] {
  if (!extra || extra.length === 0) {
    return [...DEFAULT_ICE_SERVERS];
  }
  const seen = new Set<string>();
  const merged: RTCIceServer[] = [];
  for (const entry of [...extra, ...DEFAULT_ICE_SERVERS]) {
    const key = JSON.stringify(entry);
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(entry);
    }
  }
  return merged;
}

/**
 * WebRTC P2P mesh + lightweight WebSocket signaling provider for a Yjs Doc & Awareness.
 *
 * - Exchanges CRDT sync and awareness directly peer-to-peer over `RTCDataChannel("yjs-sync")`.
 * - Uses deterministic initiator ordering (`self.peerId < remotePeerId`) to avoid offer glare.
 * - Supports `signalingUrl = "local"` (and optional co-enabled BroadcastChannel) for zero-server
 *   same-device multi-window collaboration testing.
 */
export class WebRtcYjsProvider {
  private readonly roomId: string;
  private readonly signalingUrl: string;
  private readonly doc: Y.Doc;
  private readonly awareness: Awareness;
  private readonly self: CollabPeerInfo;
  private readonly authToken?: string;
  private readonly repo?: string;
  private readonly onStatus?: (s: CollabConnectionState) => void;
  private readonly onError?: (msg: string) => void;

  private iceServers: RTCIceServer[] = [...DEFAULT_ICE_SERVERS];
  private ws: WebSocket | null = null;
  private bc: BroadcastChannel | null = null;
  private peers = new Map<string, PeerLink>();
  private broadcastPeers = new Map<string, number | undefined>();

  private status: CollabConnectionState = "disconnected";
  private destroyed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private keepaliveTimer: ReturnType<typeof setInterval> | null = null;

  private readonly handleDocUpdate: (update: Uint8Array, origin: unknown) => void;
  private readonly handleAwarenessUpdate: (
    changes: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ) => void;

  constructor(options: WebRtcYjsProviderOptions) {
    this.roomId = options.roomId;
    this.signalingUrl = options.signalingUrl.trim();
    this.doc = options.doc;
    this.awareness = options.awareness;
    this.self = options.self;
    this.authToken = options.authToken;
    this.repo = options.repo;
    this.onStatus = options.onStatus;
    this.onError = options.onError;

    this.handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (this.destroyed || origin === REMOTE_ORIGIN) return;
      this.broadcastFrame(encodeUpdateFrame(update));
    };

    this.handleAwarenessUpdate = ({ added, updated, removed }, origin: unknown) => {
      if (this.destroyed || origin === REMOTE_ORIGIN) return;
      const changed = added.concat(updated).concat(removed);
      if (changed.length === 0) return;
      this.broadcastFrame(encodeAwarenessFrame(this.awareness, changed));
    };

    this.doc.on("update", this.handleDocUpdate);
    this.awareness.on("update", this.handleAwarenessUpdate);

    const isLocalMode = this.signalingUrl.toLowerCase() === "local";
    const shouldAttachBroadcast =
      isLocalMode || options.enableBroadcastChannel !== false;

    if (shouldAttachBroadcast && typeof BroadcastChannel !== "undefined") {
      this.setupBroadcastChannel();
    }

    if (isLocalMode) {
      this.setStatus(this.broadcastPeers.size > 0 ? "connected" : "solo");
    } else if (this.signalingUrl.length > 0) {
      this.setStatus("connecting");
      this.connectSignaling();
    } else {
      this.setStatus("disconnected");
    }
  }

  public getStatus(): CollabConnectionState {
    return this.status;
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;

    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.keepaliveTimer !== null) {
      clearInterval(this.keepaliveTimer);
      this.keepaliveTimer = null;
    }

    // Broadcast our departure on awareness before tearing down transports.
    try {
      removeAwarenessStates(this.awareness, [this.doc.clientID], "local");
    } catch {
      // Ignore if awareness was already torn down.
    }

    this.doc.off("update", this.handleDocUpdate);
    this.awareness.off("update", this.handleAwarenessUpdate);

    for (const peerId of Array.from(this.peers.keys())) {
      this.closePeer(peerId);
    }
    this.peers.clear();

    if (this.bc) {
      try {
        const bye: BroadcastEnvelope = {
          kind: "bye",
          peerId: this.self.peerId,
          clientId: this.doc.clientID,
        };
        this.bc.postMessage(bye);
      } catch {
        // Ignore channel errors during shutdown.
      }
      this.bc.close();
      this.bc = null;
    }
    this.broadcastPeers.clear();

    if (this.ws) {
      try {
        this.ws.onopen = null;
        this.ws.onmessage = null;
        this.ws.onerror = null;
        this.ws.onclose = null;
        this.ws.close(1000, "leave");
      } catch {
        // Ignore close errors.
      }
      this.ws = null;
    }

    this.setStatus("disconnected");
  }

  private setStatus(next: CollabConnectionState): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatus?.(next);
  }

  private refreshConnectionStatus(): void {
    if (this.destroyed) {
      this.setStatus("disconnected");
      return;
    }
    let openChannels = 0;
    for (const link of this.peers.values()) {
      if (link.dc && link.dc.readyState === "open") {
        openChannels += 1;
      }
    }
    if (openChannels > 0 || this.broadcastPeers.size > 0) {
      this.setStatus("connected");
      return;
    }
    const isLocalMode = this.signalingUrl.toLowerCase() === "local";
    if (isLocalMode || (this.ws && this.ws.readyState === WebSocket.OPEN)) {
      this.setStatus("solo");
      return;
    }
    if (this.signalingUrl.length > 0) {
      this.setStatus("connecting");
    } else {
      this.setStatus("disconnected");
    }
  }

  // ---------- Same-device BroadcastChannel transport ----------

  private setupBroadcastChannel(): void {
    const channel = new BroadcastChannel(`prr-collab:${this.roomId}`);
    this.bc = channel;

    channel.onmessage = (event: MessageEvent<BroadcastEnvelope>) => {
      if (this.destroyed) return;
      const msg = event.data;
      if (!msg || typeof msg !== "object" || msg.peerId === this.self.peerId) {
        return;
      }

      if (msg.kind === "hello") {
        const isNew = !this.broadcastPeers.has(msg.peerId);
        this.broadcastPeers.set(msg.peerId, msg.clientId);
        if (isNew) {
          this.postBroadcast({
            kind: "hello",
            peerId: this.self.peerId,
            clientId: this.doc.clientID,
          });
        }
        this.postBroadcast({
          kind: "frame",
          peerId: this.self.peerId,
          frame: encodeSyncStep1Frame(this.doc),
        });
        this.postBroadcast({
          kind: "frame",
          peerId: this.self.peerId,
          frame: encodeAwarenessFrame(this.awareness, [this.doc.clientID]),
        });
        this.refreshConnectionStatus();
        return;
      }

      if (msg.kind === "bye") {
        const knownClientId = msg.clientId ?? this.broadcastPeers.get(msg.peerId);
        this.broadcastPeers.delete(msg.peerId);
        if (typeof knownClientId === "number") {
          removeAwarenessStates(this.awareness, [knownClientId], REMOTE_ORIGIN);
        }
        this.refreshConnectionStatus();
        return;
      }

      if (msg.kind === "frame" && msg.frame) {
        const bytes = msg.frame instanceof Uint8Array ? msg.frame : new Uint8Array(msg.frame);
        try {
          const { reply } = processBinaryFrame(bytes, this.doc, this.awareness, REMOTE_ORIGIN);
          if (reply) {
            this.postBroadcast({
              kind: "frame",
              peerId: this.self.peerId,
              frame: reply,
            });
          }
        } catch (err) {
          this.onError?.(err instanceof Error ? err.message : "Failed to decode sync frame");
        }
      }
    };

    this.postBroadcast({
      kind: "hello",
      peerId: this.self.peerId,
      clientId: this.doc.clientID,
    });
  }

  private postBroadcast(envelope: BroadcastEnvelope): void {
    if (!this.bc || this.destroyed) return;
    try {
      this.bc.postMessage(envelope);
    } catch {
      // Ignore closed channel errors.
    }
  }

  // ---------- WebSocket signaling ----------

  private buildSignalingEndpoint(): string {
    const base = normalizeWsBaseUrl(this.signalingUrl);
    const url = `${base}/room/${encodeURIComponent(this.roomId)}`;
    if (this.repo && this.repo.trim().length > 0) {
      return `${url}?repo=${encodeURIComponent(this.repo.trim())}`;
    }
    return url;
  }

  private connectSignaling(): void {
    if (this.destroyed || typeof WebSocket === "undefined") return;

    const endpoint = this.buildSignalingEndpoint();
    let ws: WebSocket;
    try {
      ws = new WebSocket(endpoint);
    } catch (err) {
      this.onError?.(
        err instanceof Error ? err.message : "Failed to open collaboration signaling connection",
      );
      this.scheduleReconnect();
      return;
    }

    this.ws = ws;

    ws.onopen = () => {
      if (this.destroyed || this.ws !== ws) return;
      this.reconnectAttempts = 0;

      const joinPayload: Record<string, unknown> = {
        type: "join",
        roomId: this.roomId,
        peer: this.self,
      };
      if (this.authToken) {
        joinPayload.token = this.authToken;
      }
      if (this.repo) {
        joinPayload.repo = this.repo;
      }
      this.sendSignaling(joinPayload);
      this.refreshConnectionStatus();

      if (this.keepaliveTimer !== null) {
        clearInterval(this.keepaliveTimer);
      }
      this.keepaliveTimer = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.sendSignaling({ type: "ping" });
        }
      }, WS_KEEPALIVE_MS);
    };

    ws.onmessage = (event: MessageEvent) => {
      if (this.destroyed || this.ws !== ws) return;
      if (typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as InboundSignalingMessage;
        void this.handleSignalingMessage(msg);
      } catch {
        // Ignore malformed non-JSON messages.
      }
    };

    ws.onerror = () => {
      if (this.destroyed || this.ws !== ws) return;
      this.onError?.("Signaling connection error. Retrying…");
    };

    ws.onclose = () => {
      if (this.keepaliveTimer !== null) {
        clearInterval(this.keepaliveTimer);
        this.keepaliveTimer = null;
      }
      if (this.ws === ws) {
        this.ws = null;
      }
      if (this.destroyed) return;
      this.refreshConnectionStatus();
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) return;
    const delay = Math.min(
      WS_RECONNECT_MAX_MS,
      WS_RECONNECT_BASE_MS * Math.pow(2, this.reconnectAttempts),
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.destroyed) {
        this.connectSignaling();
      }
    }, delay);
  }

  private sendSignaling(payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send failure; onclose will schedule reconnect.
    }
  }

  private async handleSignalingMessage(msg: InboundSignalingMessage): Promise<void> {
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "ice-servers" && msg.iceServers) {
      this.iceServers = mergeIceServers(msg.iceServers);
      return;
    }

    if (msg.type === "peers" || msg.type === "welcome") {
      if (msg.iceServers) {
        this.iceServers = mergeIceServers(msg.iceServers);
      }
      const list = msg.peers ?? [];
      for (const entry of list) {
        const remoteId = typeof entry === "string" ? entry : entry?.peerId;
        if (!remoteId || remoteId === this.self.peerId) continue;
        await this.ensurePeer(remoteId);
      }
      this.refreshConnectionStatus();
      return;
    }

    if (msg.type === "peer-joined") {
      if (msg.iceServers) {
        this.iceServers = mergeIceServers(msg.iceServers);
      }
      const remoteId = msg.peer?.peerId ?? msg.peerId;
      if (remoteId && remoteId !== this.self.peerId) {
        await this.ensurePeer(remoteId);
      }
      return;
    }

    if (msg.type === "peer-left") {
      const remoteId = msg.peerId ?? msg.peer?.peerId;
      if (remoteId) {
        this.closePeer(remoteId);
        this.refreshConnectionStatus();
      }
      return;
    }

    if (msg.type === "signal") {
      const from = msg.from;
      if (!from || from === this.self.peerId) return;
      const payload = this.extractSignalPayload(msg);
      if (!payload) return;
      await this.handleSignal(from, payload);
      return;
    }

    if (msg.type === "error") {
      this.onError?.(msg.message ?? msg.error ?? "Collaboration signaling error");
    }
  }

  private extractSignalPayload(
    msg: Extract<InboundSignalingMessage, { type: "signal" }>,
  ): SignalPayload | null {
    if (msg.payload && typeof msg.payload === "object") {
      return msg.payload;
    }
    if (msg.data && typeof msg.data === "object") {
      return msg.data;
    }
    if (msg.sdp?.type === "offer" || msg.sdp?.type === "answer") {
      return { type: msg.sdp.type, sdp: msg.sdp.sdp };
    }
    if (msg.candidate) {
      return { type: "candidate", candidate: msg.candidate };
    }
    return null;
  }

  // ---------- WebRTC peer mesh ----------

  private createPeerLink(remotePeerId: string): PeerLink {
    const existing = this.peers.get(remotePeerId);
    if (existing) return existing;

    if (typeof RTCPeerConnection === "undefined") {
      throw new Error("WebRTC is not supported in this environment");
    }

    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const link: PeerLink = {
      remotePeerId,
      pc,
      dc: null,
      pendingCandidates: [],
      awarenessClientIds: new Set<number>(),
    };
    this.peers.set(remotePeerId, link);

    pc.onicecandidate = (event) => {
      if (this.destroyed || !event.candidate) return;
      this.sendSignaling({
        type: "signal",
        to: remotePeerId,
        payload: {
          type: "candidate",
          candidate: event.candidate.toJSON(),
        },
      });
    };

    pc.ondatachannel = (event) => {
      if (this.destroyed) return;
      this.attachDataChannel(link, event.channel);
    };

    pc.onconnectionstatechange = () => {
      if (this.destroyed) return;
      const state = pc.connectionState;
      if (state === "failed" || state === "closed") {
        this.closePeer(remotePeerId);
        this.refreshConnectionStatus();
      } else if (state === "disconnected") {
        this.refreshConnectionStatus();
      }
    };

    return link;
  }

  private async ensurePeer(remotePeerId: string): Promise<void> {
    if (this.destroyed || this.peers.has(remotePeerId)) return;
    let link: PeerLink;
    try {
      link = this.createPeerLink(remotePeerId);
    } catch (err) {
      this.onError?.(err instanceof Error ? err.message : "Unable to start WebRTC peer");
      return;
    }

    // Deterministic initiator avoids simultaneous offer glare.
    const isInitiator = this.self.peerId < remotePeerId;
    if (!isInitiator) return;

    try {
      const dc = link.pc.createDataChannel("yjs-sync", { ordered: true });
      this.attachDataChannel(link, dc);

      const offer = await link.pc.createOffer();
      if (this.destroyed) return;
      await link.pc.setLocalDescription(offer);
      if (this.destroyed) return;
      this.sendSignaling({
        type: "signal",
        to: remotePeerId,
        payload: {
          type: "offer",
          sdp: offer.sdp,
        },
      });
    } catch (err) {
      this.onError?.(err instanceof Error ? err.message : "Failed to create WebRTC offer");
      this.closePeer(remotePeerId);
    }
  }

  private async handleSignal(from: string, payload: SignalPayload): Promise<void> {
    if (this.destroyed) return;
    let link = this.peers.get(from);
    if (!link) {
      try {
        link = this.createPeerLink(from);
      } catch (err) {
        this.onError?.(err instanceof Error ? err.message : "Unable to accept WebRTC peer");
        return;
      }
    }

    try {
      if (payload.type === "offer" && payload.sdp) {
        await link.pc.setRemoteDescription({ type: "offer", sdp: payload.sdp });
        if (this.destroyed) return;
        await this.flushIceCandidates(link);
        if (this.destroyed) return;
        const answer = await link.pc.createAnswer();
        if (this.destroyed) return;
        await link.pc.setLocalDescription(answer);
        if (this.destroyed) return;
        this.sendSignaling({
          type: "signal",
          to: from,
          payload: {
            type: "answer",
            sdp: answer.sdp,
          },
        });
        return;
      }

      if (payload.type === "answer" && payload.sdp) {
        if (link.pc.signalingState === "have-local-offer") {
          await link.pc.setRemoteDescription({ type: "answer", sdp: payload.sdp });
          if (this.destroyed) return;
          await this.flushIceCandidates(link);
        }
        return;
      }

      if (
        (payload.type === "candidate" || payload.type === "ice-candidate") &&
        payload.candidate
      ) {
        if (link.pc.remoteDescription) {
          await link.pc.addIceCandidate(payload.candidate);
        } else {
          link.pendingCandidates.push(payload.candidate);
        }
      }
    } catch (err) {
      this.onError?.(
        err instanceof Error ? err.message : `WebRTC signaling failed for peer ${from}`,
      );
    }
  }

  private async flushIceCandidates(link: PeerLink): Promise<void> {
    if (link.pendingCandidates.length === 0) return;
    const queued = link.pendingCandidates.splice(0, link.pendingCandidates.length);
    for (const candidate of queued) {
      try {
        await link.pc.addIceCandidate(candidate);
      } catch {
        // Ignore stale candidates.
      }
    }
  }

  private attachDataChannel(link: PeerLink, dc: RTCDataChannel): void {
    if (link.dc && link.dc !== dc) {
      try {
        link.dc.onopen = null;
        link.dc.onmessage = null;
        link.dc.onclose = null;
        link.dc.close();
      } catch {
        // Ignore already-closed channels.
      }
    }
    link.dc = dc;
    dc.binaryType = "arraybuffer";

    dc.onopen = () => {
      if (this.destroyed) return;
      this.sendFrameToChannel(dc, encodeSyncStep1Frame(this.doc));
      this.sendFrameToChannel(dc, encodeAwarenessFrame(this.awareness, [this.doc.clientID]));
      this.sendFrameToChannel(dc, encodeQueryAwarenessFrame());
      this.refreshConnectionStatus();
    };

    dc.onmessage = (event: MessageEvent) => {
      if (this.destroyed) return;
      void this.handleChannelMessage(link, dc, event.data);
    };

    dc.onclose = () => {
      if (this.destroyed) return;
      this.refreshConnectionStatus();
    };
  }

  private async handleChannelMessage(
    link: PeerLink,
    dc: RTCDataChannel,
    raw: unknown,
  ): Promise<void> {
    let bytes: Uint8Array;
    if (raw instanceof ArrayBuffer) {
      bytes = new Uint8Array(raw);
    } else if (raw instanceof Uint8Array) {
      bytes = raw;
    } else if (typeof Blob !== "undefined" && raw instanceof Blob) {
      bytes = new Uint8Array(await raw.arrayBuffer());
    } else {
      return;
    }

    try {
      const { reply, touchedAwarenessClients } = processBinaryFrame(
        bytes,
        this.doc,
        this.awareness,
        REMOTE_ORIGIN,
      );
      for (const clientId of touchedAwarenessClients) {
        link.awarenessClientIds.add(clientId);
      }
      if (reply) {
        this.sendFrameToChannel(dc, reply);
      }
    } catch (err) {
      this.onError?.(err instanceof Error ? err.message : "Failed to apply peer update");
    }
  }

  private sendFrameToChannel(dc: RTCDataChannel, frame: Uint8Array): void {
    if (dc.readyState !== "open") return;
    try {
      const copy = new Uint8Array(frame.byteLength);
      copy.set(frame);
      dc.send(copy.buffer);
    } catch {
      // Channel closed mid-send; onclose handles state refresh.
    }
  }

  private broadcastFrame(frame: Uint8Array): void {
    for (const link of this.peers.values()) {
      if (link.dc && link.dc.readyState === "open") {
        this.sendFrameToChannel(link.dc, frame);
      }
    }
    if (this.bc && this.broadcastPeers.size > 0) {
      this.postBroadcast({
        kind: "frame",
        peerId: this.self.peerId,
        frame,
      });
    }
  }

  private closePeer(remotePeerId: string): void {
    const link = this.peers.get(remotePeerId);
    if (!link) return;
    this.peers.delete(remotePeerId);

    if (link.awarenessClientIds.size > 0) {
      try {
        removeAwarenessStates(
          this.awareness,
          Array.from(link.awarenessClientIds),
          REMOTE_ORIGIN,
        );
      } catch {
        // Ignore if awareness is already disposed.
      }
      link.awarenessClientIds.clear();
    }

    if (link.dc) {
      try {
        link.dc.onopen = null;
        link.dc.onmessage = null;
        link.dc.onclose = null;
        link.dc.close();
      } catch {
        // Ignore close errors.
      }
    }

    try {
      link.pc.onicecandidate = null;
      link.pc.ondatachannel = null;
      link.pc.onconnectionstatechange = null;
      link.pc.close();
    } catch {
      // Ignore close errors.
    }
  }
}
