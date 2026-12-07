import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness";
import * as Y from "yjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CollabSession, deriveRoomId, PEER_COLORS, pickPeerColor } from "./collabSession";
import {
  encodeAwarenessFrame,
  encodeSyncStep1Frame,
  processBinaryFrame,
} from "./webrtcProvider";

function syncDocsBidirectional(a: CollabSession, b: CollabSession): void {
  const svA = Y.encodeStateVector(a.doc);
  const svB = Y.encodeStateVector(b.doc);
  const diffForB = Y.encodeStateAsUpdate(a.doc, svB);
  const diffForA = Y.encodeStateAsUpdate(b.doc, svA);
  Y.applyUpdate(b.doc, diffForB, "sync-test");
  Y.applyUpdate(a.doc, diffForA, "sync-test");
}

function syncAwarenessFrom(source: CollabSession, target: CollabSession): void {
  const clients = Array.from(source.awareness.getStates().keys());
  const payload = encodeAwarenessUpdate(source.awareness, clients);
  applyAwarenessUpdate(target.awareness, payload, "sync-test");
}

describe("CollabSession", () => {
  const sessions: CollabSession[] = [];

  function makeSession(overrides: {
    name: string;
    login: string;
    peerId?: string;
    roomId?: string;
  }): CollabSession {
    const s = new CollabSession({
      roomId: overrides.roomId ?? "gh-lab-paper-main",
      signalingUrl: "",
      self: {
        peerId: overrides.peerId,
        name: overrides.name,
        login: overrides.login,
      },
      offline: true,
    });
    sessions.push(s);
    return s;
  }

  afterEach(() => {
    while (sessions.length > 0) {
      sessions.pop()?.destroy();
    }
  });

  it("converges two independent sessions to identical text under concurrent character edits", () => {
    const alice = makeSession({ name: "Prof. Alice", login: "alice", peerId: "peer-a" });
    const bob = makeSession({ name: "Dr. Bob", login: "bob", peerId: "peer-b" });

    const remoteUpdatesOnBob = vi.fn();
    bob.onFileUpdate(remoteUpdatesOnBob);

    // Seed initial file on Alice and sync to Bob
    const aliceMain = alice.hydrateFile("main.tex", "\\section{Intro}\nHello world.");
    syncDocsBidirectional(alice, bob);
    expect(bob.getFileContent("main.tex")).toBe("\\section{Intro}\nHello world.");
    expect(remoteUpdatesOnBob).toHaveBeenCalledWith("main.tex", "\\section{Intro}\nHello world.");

    const bobMain = bob.hydrateFile("main.tex", "\\section{Intro}\nHello world.");

    // Perform concurrent character-level edits before syncing
    aliceMain.insert(16, "Dear "); // Before "Hello"
    aliceMain.insert(aliceMain.length, " From Alice.");

    bobMain.delete(16, 5); // Delete "Hello"
    bobMain.insert(16, "Greetings");
    bobMain.insert(bobMain.length, " From Bob.");

    // Sync in both directions
    syncDocsBidirectional(alice, bob);

    const textA = alice.getFileContent("main.tex");
    const textB = bob.getFileContent("main.tex");
    expect(textA).toBe(textB);
    expect(textA).toContain("Dear ");
    expect(textA).toContain("Greetings");
    expect(textA).toContain("From Alice.");
    expect(textA).toContain("From Bob.");
  });

  it("isolates multiple files cleanly (main.tex vs sections/intro.tex)", () => {
    const alice = makeSession({ name: "Alice", login: "alice", peerId: "peer-a" });
    const bob = makeSession({ name: "Bob", login: "bob", peerId: "peer-b" });

    const aliceMain = alice.hydrateFile("main.tex", "\\input{sections/intro}");
    const aliceIntro = alice.hydrateFile("sections/intro.tex", "Initial introduction.");

    syncDocsBidirectional(alice, bob);

    const bobIntro = bob.hydrateFile("sections/intro.tex", "SHOULD NOT OVERWRITE");
    bobIntro.insert(bobIntro.length, " Extended by Bob.");
    aliceMain.insert(aliceMain.length, "\n\\bibliography{refs}");

    syncDocsBidirectional(alice, bob);

    expect(alice.getFileContent("main.tex")).toBe("\\input{sections/intro}\n\\bibliography{refs}");
    expect(bob.getFileContent("main.tex")).toBe("\\input{sections/intro}\n\\bibliography{refs}");

    expect(alice.getFileContent("sections/intro.tex")).toBe("Initial introduction. Extended by Bob.");
    expect(bob.getFileContent("sections/intro.tex")).toBe("Initial introduction. Extended by Bob.");
    expect(aliceIntro.toString()).not.toContain("bibliography");
  });

  it("hydrateFile does NOT duplicate text when remote state already arrived", () => {
    const host = makeSession({ name: "Host", login: "host", peerId: "peer-host" });
    const joiner = makeSession({ name: "Joiner", login: "joiner", peerId: "peer-joiner" });

    const original = "\\documentclass{article}\n\\begin{document}\nProof.\n\\end{document}";
    host.hydrateFile("main.tex", original);

    // Remote state reaches joiner BEFORE joiner hydrates from local disk
    const remoteState = Y.encodeStateAsUpdate(host.doc);
    Y.applyUpdate(joiner.doc, remoteState, "collab-remote");

    // Now joiner calls hydrateFile with its local disk copy
    joiner.hydrateFile("main.tex", original);

    expect(joiner.getFileContent("main.tex")).toBe(original);

    // Even if content is later cleared by user, calling hydrateFile again does not re-insert
    const yText = joiner.hydrateFile("main.tex", original);
    yText.delete(0, yText.length);
    joiner.hydrateFile("main.tex", original);
    expect(joiner.getFileContent("main.tex")).toBe("");
  });

  it("produces deduplicated GitHub Co-authored-by trailers excluding self", () => {
    const alice = makeSession({ name: "Prof. Alice", login: "alice", peerId: "peer-alice" });
    const bob = makeSession({ name: "Dr. Bob", login: "@bob-researcher", peerId: "peer-bob" });
    const bobSecondTab = makeSession({
      name: "Dr. Bob",
      login: "BOB-RESEARCHER",
      peerId: "peer-bob-2",
    });
    const carol = makeSession({ name: "Carol Chen", login: "carolchen", peerId: "peer-carol" });

    syncAwarenessFrom(bob, alice);
    syncAwarenessFrom(bobSecondTab, alice);
    syncAwarenessFrom(carol, alice);

    // Verify online peers includes self + remotes
    const online = alice.getOnlinePeers();
    expect(online.map((p) => p.peerId)).toEqual(
      expect.arrayContaining(["peer-alice", "peer-bob", "peer-carol"]),
    );

    // Even if Carol disconnects later, her co-author attribution persists for the session checkpoint
    removeAwarenessStates(carol.awareness, [carol.doc.clientID], "local");
    syncAwarenessFrom(carol, alice);

    const trailers = alice.getCoAuthorTrailers();
    expect(trailers).toEqual([
      "Co-authored-by: Carol Chen <carolchen@users.noreply.github.com>",
      "Co-authored-by: Dr. Bob <BOB-RESEARCHER@users.noreply.github.com>",
    ]);
    expect(trailers.some((t) => t.toLowerCase().includes("alice"))).toBe(false);
  });

  it("tracks activeFile in awareness state and caches CodeMirror extensions cleanly", () => {
    const alice = makeSession({ name: "Alice", login: "alice", peerId: "peer-alice" });
    alice.setActiveFile("sections/methods.tex");
    expect(alice.getOnlinePeers()[0]?.activeFile).toBe("sections/methods.tex");

    const ext = alice.extensionForFile("sections/methods.tex");
    expect(ext).toBeTruthy();
  });

  it("round-trips framed binary sync and awareness messages cleanly", () => {
    const a = makeSession({ name: "Alice", login: "alice", peerId: "peer-a" });
    const b = makeSession({ name: "Bob", login: "bob", peerId: "peer-b" });

    a.hydrateFile("main.tex", "Theorem 1.");

    const step1 = encodeSyncStep1Frame(b.doc);
    const { reply: step2 } = processBinaryFrame(step1, a.doc, a.awareness);
    expect(step2).not.toBeNull();
    processBinaryFrame(step2!, b.doc, b.awareness);
    expect(b.getFileContent("main.tex")).toBe("Theorem 1.");

    const awFrame = encodeAwarenessFrame(a.awareness, [a.doc.clientID]);
    const { touchedAwarenessClients } = processBinaryFrame(awFrame, b.doc, b.awareness);
    expect(touchedAwarenessClients).toContain(a.doc.clientID);
  });

  it("deriveRoomId produces clean deterministic URL-safe room slugs", () => {
    expect(deriveRoomId("SatyajitPaul", "PreRevise_Paper", "main")).toBe(
      "gh-satyajitpaul-prerevise_paper-main",
    );
    expect(deriveRoomId("My Lab", "NeurIPS 2026 / Draft", "feat/review-1")).toBe(
      "gh-my-lab-neurips-2026-draft-feat-review-1",
    );
  });

  it("pickPeerColor deterministically selects a palette color", () => {
    const c1 = pickPeerColor("adalovelace");
    const c2 = pickPeerColor("AdaLovelace");
    expect(c1).toBe(c2);
    expect(PEER_COLORS).toContain(c1);
  });

  it("preserves full main.tex content across immediate enter-live -> edit -> leave-live cycle", () => {
    const sess = makeSession({ name: "Prof. Rao", login: "profrao", peerId: "peer-rao" });
    const initialLatex =
      "\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\nHello!\n\\end{document}\n";

    // Entering live mode immediately hydrates the active file synchronously.
    const yText = sess.hydrateFile("main.tex", initialLatex);
    expect(yText.toString()).toBe(initialLatex);
    expect(sess.getFileContent("main.tex")).toBe(initialLatex);

    // Edit while live, then read before destroying (leave-live flow).
    yText.insert(yText.length, "% Edited live\n");
    const preservedOnExit = sess.getFileContent("main.tex");
    expect(preservedOnExit).toBe(`${initialLatex}% Edited live\n`);
    expect(sess.getSyncedFilePaths()).toContain("main.tex");

    sess.destroy();
    expect(preservedOnExit.length).toBeGreaterThan(0);
  });
});
