import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef } from "react";
import { api } from "./ipc";
import type {
  Annotation,
  AnnotationInput,
  AskScope,
  CommentDraft,
  Item,
  ItemFilter,
  ItemNote,
  Project,
  ReviewComment,
  ReviewCommentUpdate,
  ReviewRound,
  Settings,
  Stage,
  TrackerCard,
  BrainstormSection,
  CeilingMode,
  CeilingProposal,
  BrainstormStatus,
  DiscussionKind,
  PaperRole,
  TaskKind,
} from "./types";

export const keys = {
  library: ["library"] as const,
  settings: ["settings"] as const,
  items: (f: ItemFilter) => ["items", f] as const,
  item: (id: number) => ["item", id] as const,
  tags: ["tags"] as const,
  collections: ["collections"] as const,
  projects: ["projects"] as const,
  project: (id: number) => ["project", id] as const,
  projectFiles: (id: number) => ["projectFiles", id] as const,
  templates: ["templates"] as const,
  annotations: (itemId: number) => ["annotations", itemId] as const,
  itemNote: (itemId: number) => ["itemNote", itemId] as const,
  // M7 tracker
  trackerCards: ["trackerCards"] as const,
  stageHistory: (projectId: number) => ["stageHistory", projectId] as const,
  reviewRounds: (projectId: number) => ["reviewRounds", projectId] as const,
  reviewComments: (roundId: number) => ["reviewComments", roundId] as const,
  snapshots: (projectId: number) => ["snapshots", projectId] as const,
  snapshotDiff: (projectId: number, from: string, to: string | null) =>
    ["snapshotDiff", projectId, from, to] as const,
  // M9 relations, AI detector & Research Hub
  itemsUsage: ["itemsUsage"] as const,
  itemProjects: (itemId: number) => ["itemProjects", itemId] as const,
  projectPapers: (projectId: number) => ["projectPapers", projectId] as const,
  projectAi: (projectId: number) => ["projectAi", projectId] as const,
  itemAi: (itemId: number) => ["itemAi", itemId] as const,
  projectNote: (projectId: number) => ["projectNote", projectId] as const,
  brainstorm: (projectId: number) => ["brainstorm", projectId] as const,
  discussions: (projectId: number) => ["discussions", projectId] as const,
  projectTasks: (projectId: number, kind?: TaskKind | null) =>
    ["projectTasks", projectId, kind ?? "all"] as const,
  projectReadiness: (projectId: number) => ["projectReadiness", projectId] as const,
  // M10 Paper Intelligence
  assistantStatus: ["assistantStatus"] as const,
  assistantModels: ["assistantModels"] as const,
  deviceProfile: ["deviceProfile"] as const,
  ceilingProposal: (mode: CeilingMode) => ["ceilingProposal", mode] as const,
  hfAuthStatus: ["hfAuthStatus"] as const,
  assistantIndexStatus: (scope: AskScope) =>
    ["assistantIndexStatus", scope.kind, scope.kind === "paper" ? scope.itemId : scope.projectId] as const,
  assistantChat: (scope: AskScope) =>
    ["assistantChat", scope.kind, scope.kind === "paper" ? scope.itemId : scope.projectId] as const,
};

export const useLibrary = () => useQuery({ queryKey: keys.library, queryFn: api.currentLibrary });
// M10 Paper Intelligence. Status is pushed via `assistant://state` (useAssistantEvents).
export const useAssistantStatus = () =>
  useQuery({ queryKey: keys.assistantStatus, queryFn: api.assistantGetStatus });
export const useAssistantModels = (enabled: boolean) =>
  useQuery({ queryKey: keys.assistantModels, queryFn: api.assistantListModels, enabled });
export const useHfAuthStatus = () =>
  useQuery({ queryKey: keys.hfAuthStatus, queryFn: api.assistantHfAuthStatus });
export const useAssistantIndexStatus = (scope: AskScope, enabled = true) =>
  useQuery({
    queryKey: keys.assistantIndexStatus(scope),
    queryFn: () => api.assistantIndexStatus(scope),
    enabled,
  });
export const useAssistantChat = (scope: AskScope, enabled = true) =>
  useQuery({
    queryKey: keys.assistantChat(scope),
    queryFn: () => api.assistantListChat(scope),
    enabled,
  });
/** Hardware probe: only run once the user opts in; cached for the app session. */
export const useDeviceProfile = (enabled: boolean) =>
  useQuery({
    queryKey: keys.deviceProfile,
    queryFn: api.assistantProfileDevice,
    enabled,
    staleTime: Infinity,
  });

const CEILING_MODES: CeilingMode[] = ["eco", "balanced", "performance"];
/** One proposal per mode (derived from the cached device profile on the backend). */
export function useCeilingProposals(enabled: boolean) {
  const results = useQueries({
    queries: CEILING_MODES.map((mode) => ({
      queryKey: keys.ceilingProposal(mode),
      queryFn: () => api.assistantProposeCeiling(mode),
      enabled,
      staleTime: Infinity,
    })),
  });
  const proposals: Partial<Record<CeilingMode, CeilingProposal>> = {};
  results.forEach((r, i) => {
    if (r.data) proposals[CEILING_MODES[i]] = r.data;
  });
  return {
    proposals,
    isLoading: results.some((r) => r.isLoading),
    error: results.find((r) => r.error)?.error ?? null,
  };
}

export const useSettings = () => useQuery({ queryKey: keys.settings, queryFn: api.getSettings });
export const useItems = (f: ItemFilter) =>
  useQuery({ queryKey: keys.items(f), queryFn: () => api.listItems(f) });
export const useItem = (id: number | null) =>
  useQuery({
    queryKey: keys.item(id ?? -1),
    queryFn: () => api.getItem(id!),
    enabled: id != null,
  });
export const useTags = () => useQuery({ queryKey: keys.tags, queryFn: api.listTags });
export const useCollections = () =>
  useQuery({ queryKey: keys.collections, queryFn: api.listCollections });

/** Invalidate everything that depends on library contents. */
export function useRefreshLibrary() {
  const qc = useQueryClient();
  return useCallback(
    () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["items"] }),
        qc.invalidateQueries({ queryKey: ["item"] }),
        qc.invalidateQueries({ queryKey: keys.tags }),
        qc.invalidateQueries({ queryKey: keys.collections }),
        qc.invalidateQueries({ queryKey: keys.library }),
      ]),
    [qc],
  );
}

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (s: Settings) => api.saveSettings(s),
    onSuccess: (s) => qc.setQueryData(keys.settings, s),
  });
}

export const useProjects = () => useQuery({ queryKey: keys.projects, queryFn: api.listProjects });
export const useProject = (id: number) =>
  useQuery({ queryKey: keys.project(id), queryFn: () => api.getProject(id) });
export const useProjectFiles = (id: number) =>
  useQuery({ queryKey: keys.projectFiles(id), queryFn: () => api.listProjectFiles(id) });
export const useTemplates = () =>
  useQuery({ queryKey: keys.templates, queryFn: api.listTemplates, staleTime: Infinity });

// ---------- reader: annotations & item notes ----------

export const useAnnotations = (itemId: number) =>
  useQuery({ queryKey: keys.annotations(itemId), queryFn: () => api.listAnnotations(itemId) });

export const useItemNote = (itemId: number) =>
  useQuery({ queryKey: keys.itemNote(itemId), queryFn: () => api.getItemNote(itemId) });

let tempId = -1;

/** Create with an optimistic placeholder (negative id) so highlighting feels instant. */
export function useCreateAnnotation(itemId: number) {
  const qc = useQueryClient();
  const key = keys.annotations(itemId);
  return useMutation({
    mutationFn: (input: AnnotationInput) => api.createAnnotation(input),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Annotation[]>(key);
      const temp: Annotation = { ...input, id: tempId--, createdAt: new Date().toISOString() };
      qc.setQueryData<Annotation[]>(key, (old = []) => [...old, temp]);
      return { prev, tempId: temp.id };
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(key, ctx.prev),
    onSuccess: (created, _v, ctx) =>
      qc.setQueryData<Annotation[]>(key, (old = []) =>
        old.map((a) => (a.id === ctx?.tempId ? created : a)),
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useUpdateAnnotation(itemId: number) {
  const qc = useQueryClient();
  const key = keys.annotations(itemId);
  return useMutation({
    mutationFn: (v: { id: number; color?: string; comment?: string }) =>
      api.updateAnnotation(v.id, { color: v.color, comment: v.comment }),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Annotation[]>(key);
      qc.setQueryData<Annotation[]>(key, (old = []) =>
        old.map((a) =>
          a.id === v.id
            ? ({ ...a, ...(v.color != null && { color: v.color }), ...(v.comment != null && { comment: v.comment }) } as Annotation)
            : a,
        ),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(key, ctx.prev),
    onSuccess: (updated) =>
      qc.setQueryData<Annotation[]>(key, (old = []) => old.map((a) => (a.id === updated.id ? updated : a))),
    // Re-sync after success or rollback so a rollback can't drop concurrent creates.
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useDeleteAnnotation(itemId: number) {
  const qc = useQueryClient();
  const key = keys.annotations(itemId);
  return useMutation({
    mutationFn: (id: number) => api.deleteAnnotation(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Annotation[]>(key);
      qc.setQueryData<Annotation[]>(key, (old = []) => old.filter((a) => a.id !== id));
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx && qc.setQueryData(key, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useSaveItemNote(itemId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api.saveItemNote(itemId, body),
    // Keep newer local text (typed while this save was in flight) over the server echo.
    onSuccess: (note, body) =>
      qc.setQueryData<ItemNote | null>(keys.itemNote(itemId), (old) =>
        old && old.body !== body ? { ...note, body: old.body } : note,
      ),
  });
}

/** Persist the reading position and keep the cached item in sync. */
export function useSetLastPage(itemId: number) {
  const qc = useQueryClient();
  return (page: number) =>
    api.setLastPage(itemId, page).then(() =>
      qc.setQueryData<Item>(keys.item(itemId), (old) => (old ? { ...old, lastPage: page } : old)),
    );
}

// ---------- M7 tracker (docs/contracts/m7-tracker.md) ----------

export const useTrackerCards = () =>
  useQuery({ queryKey: keys.trackerCards, queryFn: api.listTrackerCards });
export const useStageHistory = (projectId: number) =>
  useQuery({ queryKey: keys.stageHistory(projectId), queryFn: () => api.listStageHistory(projectId) });
export const useReviewRounds = (projectId: number) =>
  useQuery({ queryKey: keys.reviewRounds(projectId), queryFn: () => api.listReviewRounds(projectId) });
export const useReviewComments = (roundId: number) =>
  useQuery({ queryKey: keys.reviewComments(roundId), queryFn: () => api.listReviewComments(roundId) });
export const useSnapshots = (projectId: number) =>
  useQuery({ queryKey: keys.snapshots(projectId), queryFn: () => api.listSnapshots(projectId) });
/** `to = null` compares against the current working files, so it is never cached for long. */
export const useSnapshotDiff = (projectId: number, from: string | null, to: string | null) =>
  useQuery({
    queryKey: keys.snapshotDiff(projectId, from ?? "", to),
    queryFn: () => api.diffSnapshots(projectId, from!, to),
    enabled: !!from,
    staleTime: to ? Infinity : 0,
    gcTime: 60_000,
  });

/** Stage change (it also snapshots on the backend). Optimistic on the board so drops feel instant. */
export function useSetProjectStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; stage: Stage; note?: string }) =>
      api.setProjectStage(v.id, v.stage, v.note ?? ""),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: keys.trackerCards });
      const prev = qc.getQueryData<TrackerCard[]>(keys.trackerCards);
      qc.setQueryData<TrackerCard[]>(keys.trackerCards, (old) =>
        old?.map((c) => (c.project.id === v.id ? { ...c, project: { ...c.project, stage: v.stage } } : c)),
      );
      return { prev };
    },
    onError: (_e, _v, ctx) => ctx?.prev && qc.setQueryData(keys.trackerCards, ctx.prev),
    onSuccess: (p) => qc.setQueryData<Project>(keys.project(p.id), p),
    onSettled: (_p, _e, v) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.projects }),
        qc.invalidateQueries({ queryKey: keys.project(v.id) }),
        qc.invalidateQueries({ queryKey: keys.stageHistory(v.id) }),
        qc.invalidateQueries({ queryKey: keys.snapshots(v.id) }),
        qc.invalidateQueries({ queryKey: keys.trackerCards }),
      ]),
  });
}

/** Title / venue / deadline edits from the tracker header. */
export function useUpdateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (p: Pick<Project, "id" | "title" | "venue" | "deadline" | "mainFile">) =>
      api.updateProject(p),
    onSuccess: (p) => {
      qc.setQueryData<Project>(keys.project(p.id), p);
      qc.invalidateQueries({ queryKey: keys.projects });
      qc.invalidateQueries({ queryKey: keys.trackerCards });
    },
  });
}

function useInvalidateRounds(projectId: number) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: keys.reviewRounds(projectId) }),
      qc.invalidateQueries({ queryKey: keys.trackerCards }),
    ]);
}

export function useCreateReviewRound(projectId: number) {
  const invalidate = useInvalidateRounds(projectId);
  return useMutation({
    mutationFn: (v: { receivedAt?: string | null; dueAt?: string | null } = {}) =>
      api.createReviewRound(projectId, v.receivedAt ?? null, v.dueAt ?? null),
    onSuccess: invalidate,
  });
}

export type RoundPatch = Partial<Pick<ReviewRound, "receivedAt" | "dueAt" | "decision">>;

/**
 * Returns `save(id, patch)`. The patch is applied to the cache at once, and saves run one after
 * another, each sending the *latest cached* round, so a slow earlier save can never win over a
 * newer edit (date inputs fire on every segment). Rejects on failure after re-syncing.
 */
export function useUpdateReviewRound(projectId: number) {
  const qc = useQueryClient();
  const invalidate = useInvalidateRounds(projectId);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const queued = useRef(0);
  const invalidateRef = useRef(invalidate);
  invalidateRef.current = invalidate;

  return useCallback(
    (id: number, patch: RoundPatch): Promise<void> => {
      const key = keys.reviewRounds(projectId);
      void qc.cancelQueries({ queryKey: key });
      qc.setQueryData<ReviewRound[]>(key, (old) => old?.map((r) => (r.id === id ? { ...r, ...patch } : r)));
      queued.current++;
      const run = async () => {
        try {
          const cur = qc.getQueryData<ReviewRound[]>(key)?.find((r) => r.id === id);
          if (!cur) return;
          const saved = await api.updateReviewRound(id, cur.receivedAt, cur.dueAt, cur.decision);
          // Only the last queued save may write the server echo (later edits are still pending).
          if (queued.current === 1) {
            qc.setQueryData<ReviewRound[]>(key, (old) => old?.map((r) => (r.id === id ? saved : r)));
          }
        } catch (e) {
          await qc.invalidateQueries({ queryKey: key });
          throw e;
        } finally {
          queued.current--;
          if (queued.current === 0) void invalidateRef.current();
        }
      };
      const p = chain.current.then(run, run);
      chain.current = p.catch(() => {});
      return p;
    },
    [projectId, qc],
  );
}

export function useDeleteReviewRound(projectId: number) {
  const qc = useQueryClient();
  const invalidate = useInvalidateRounds(projectId);
  return useMutation({
    mutationFn: (id: number) => api.deleteReviewRound(id),
    onSuccess: (_v, id) => {
      qc.removeQueries({ queryKey: keys.reviewComments(id) });
      return invalidate();
    },
  });
}

function useInvalidateComments(projectId: number, roundId: number) {
  const qc = useQueryClient();
  const rounds = useInvalidateRounds(projectId);
  return () =>
    Promise.all([qc.invalidateQueries({ queryKey: keys.reviewComments(roundId) }), rounds()]);
}

export function useAddReviewComments(projectId: number, roundId: number) {
  const invalidate = useInvalidateComments(projectId, roundId);
  return useMutation({
    mutationFn: (drafts: CommentDraft[]) => api.addReviewComments(roundId, drafts),
    onSuccess: invalidate,
  });
}

/** Optimistic: status pills and autosaved responses never flicker. */
export function useUpdateReviewComment(projectId: number, roundId: number) {
  const qc = useQueryClient();
  const key = keys.reviewComments(roundId);
  const rounds = useInvalidateRounds(projectId);
  return useMutation({
    mutationFn: (u: ReviewCommentUpdate) => api.updateReviewComment(u),
    onMutate: async (u) => {
      inFlightComment.set(u.id, (inFlightComment.get(u.id) ?? 0) + 1);
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ReviewComment[]>(key);
      qc.setQueryData<ReviewComment[]>(key, (old) => old?.map((c) => (c.id === u.id ? { ...c, ...u } : c)));
      return { prev };
    },
    onError: (_e, _u, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSuccess: (saved, u) => {
      // The backend normalises reviewer / linkedFile / linkedLine: keep its copy, unless a newer
      // update of the same comment is still in flight (its echo will land later).
      if (inFlightComment.get(u.id) === 1) {
        qc.setQueryData<ReviewComment[]>(key, (old) => old?.map((c) => (c.id === saved.id ? saved : c)));
      }
      return rounds();
    },
    onSettled: (_r, _e, u) => {
      const n = (inFlightComment.get(u.id) ?? 1) - 1;
      if (n > 0) inFlightComment.set(u.id, n);
      else inFlightComment.delete(u.id);
    },
  });
}

/** In-flight update count per comment id (see `useUpdateReviewComment`). */
const inFlightComment = new Map<number, number>();

export function useDeleteReviewComment(projectId: number, roundId: number) {
  const qc = useQueryClient();
  const key = keys.reviewComments(roundId);
  const invalidate = useInvalidateComments(projectId, roundId);
  return useMutation({
    mutationFn: (id: number) => api.deleteReviewComment(id),
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ReviewComment[]>(key);
      qc.setQueryData<ReviewComment[]>(key, (old) => old?.filter((c) => c.id !== id));
      return { prev };
    },
    onError: (_e, _id, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSettled: invalidate,
  });
}

export function useReorderReviewComments(roundId: number) {
  const qc = useQueryClient();
  const key = keys.reviewComments(roundId);
  return useMutation({
    mutationFn: (ids: number[]) => api.reorderReviewComments(roundId, ids),
    onMutate: async (ids) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<ReviewComment[]>(key);
      if (prev) {
        const byId = new Map(prev.map((c) => [c.id, c]));
        qc.setQueryData<ReviewComment[]>(
          key,
          ids.flatMap((id, i) => {
            const c = byId.get(id);
            return c ? [{ ...c, position: i }] : [];
          }),
        );
      }
      return { prev };
    },
    onError: (_e, _ids, ctx) => ctx?.prev && qc.setQueryData(key, ctx.prev),
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });
}

export function useSnapshotNow(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (message: string) => api.snapshotProject(projectId, message),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.snapshots(projectId) }),
  });
}

export function useRestoreSnapshot(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.restoreSnapshot(projectId, id),
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.snapshots(projectId) }),
        qc.invalidateQueries({ queryKey: keys.projectFiles(projectId) }),
        qc.invalidateQueries({ queryKey: ["snapshotDiff", projectId] }),
      ]),
  });
}

// ---- M9 (v0.1.6): Relations, AI Detector & Research Hub ----

export const useItemsUsageSummary = () =>
  useQuery({ queryKey: keys.itemsUsage, queryFn: api.listItemsUsageSummary });

export const useItemProjects = (itemId: number | null) =>
  useQuery({
    queryKey: keys.itemProjects(itemId ?? -1),
    queryFn: () => api.listItemProjects(itemId!),
    enabled: itemId != null,
  });

export const useProjectPapers = (projectId: number) =>
  useQuery({
    queryKey: keys.projectPapers(projectId),
    queryFn: () => api.listProjectPapers(projectId),
  });

export function useLinkProjectItem(projectId?: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { projectId: number; itemId: number; role: PaperRole; note?: string }) =>
      api.linkProjectItem(v.projectId, v.itemId, v.role, v.note ?? ""),
    onSuccess: (_r, v) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.itemsUsage }),
        qc.invalidateQueries({ queryKey: keys.itemProjects(v.itemId) }),
        qc.invalidateQueries({ queryKey: keys.projectPapers(v.projectId) }),
        ...(projectId != null
          ? [qc.invalidateQueries({ queryKey: keys.projectReadiness(projectId) })]
          : []),
      ]),
  });
}

export function useUnlinkProjectItem(projectId?: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { projectId: number; itemId: number }) =>
      api.unlinkProjectItem(v.projectId, v.itemId),
    onSuccess: (_r, v) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.itemsUsage }),
        qc.invalidateQueries({ queryKey: keys.itemProjects(v.itemId) }),
        qc.invalidateQueries({ queryKey: keys.projectPapers(v.projectId) }),
        ...(projectId != null
          ? [qc.invalidateQueries({ queryKey: keys.projectReadiness(projectId) })]
          : []),
      ]),
  });
}

export function useAnalyzeProjectAi(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.analyzeProjectAi(projectId),
    onSuccess: (report) => {
      qc.setQueryData(keys.projectAi(projectId), report);
      qc.invalidateQueries({ queryKey: keys.project(projectId) });
      qc.invalidateQueries({ queryKey: keys.projects });
      qc.invalidateQueries({ queryKey: keys.trackerCards });
      qc.invalidateQueries({ queryKey: keys.projectReadiness(projectId) });
    },
  });
}

export function useAnalyzeItemAi(itemId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.analyzeItemAi(itemId),
    onSuccess: (report) => {
      qc.setQueryData(keys.itemAi(itemId), report);
      qc.invalidateQueries({ queryKey: keys.item(itemId) });
      qc.invalidateQueries({ queryKey: ["items"] });
    },
  });
}

export const useProjectNote = (projectId: number) =>
  useQuery({
    queryKey: keys.projectNote(projectId),
    queryFn: () => api.getProjectNote(projectId),
  });

export function useSaveProjectNote(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: string) => api.saveProjectNote(projectId, body),
    onSuccess: (note) => qc.setQueryData(keys.projectNote(projectId), note),
  });
}

export const useBrainstormItems = (projectId: number) =>
  useQuery({
    queryKey: keys.brainstorm(projectId),
    queryFn: () => api.listBrainstormItems(projectId),
  });

export function useCreateBrainstormItem(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      section: BrainstormSection;
      title: string;
      body?: string;
      status?: BrainstormStatus;
    }) => api.createBrainstormItem(projectId, v.section, v.title, v.body ?? "", v.status ?? "idea"),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.brainstorm(projectId) }),
  });
}

export function useUpdateBrainstormItem(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      id: number;
      section: BrainstormSection;
      title: string;
      body: string;
      status: BrainstormStatus;
    }) => api.updateBrainstormItem(v.id, v.section, v.title, v.body, v.status),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.brainstorm(projectId) }),
  });
}

export function useDeleteBrainstormItem(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteBrainstormItem(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.brainstorm(projectId) }),
  });
}

export const useDiscussions = (projectId: number) =>
  useQuery({
    queryKey: keys.discussions(projectId),
    queryFn: () => api.listDiscussions(projectId),
  });

export function useCreateDiscussion(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      author: string;
      kind: DiscussionKind;
      body: string;
      linkedFile?: string | null;
      linkedLine?: number | null;
    }) =>
      api.createDiscussion(
        projectId,
        v.author,
        v.kind,
        v.body,
        v.linkedFile ?? null,
        v.linkedLine ?? null,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.discussions(projectId) }),
  });
}

export function useUpdateDiscussion(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      id: number;
      author: string;
      kind: DiscussionKind;
      body: string;
      resolved: boolean;
      linkedFile?: string | null;
      linkedLine?: number | null;
    }) =>
      api.updateDiscussion(
        v.id,
        v.author,
        v.kind,
        v.body,
        v.resolved,
        v.linkedFile ?? null,
        v.linkedLine ?? null,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.discussions(projectId) }),
  });
}

export function useDeleteDiscussion(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteDiscussion(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.discussions(projectId) }),
  });
}

export const useProjectTasks = (projectId: number, kind?: TaskKind | null) =>
  useQuery({
    queryKey: keys.projectTasks(projectId, kind),
    queryFn: () => api.listProjectTasks(projectId, kind),
  });

export function useCreateProjectTask(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { kind: TaskKind; category?: string; title: string }) =>
      api.createProjectTask(projectId, v.kind, v.category ?? "", v.title),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projectTasks", projectId] }),
  });
}

export function useUpdateProjectTask(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; title: string; category: string; done: boolean }) =>
      api.updateProjectTask(v.id, v.title, v.category, v.done),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projectTasks", projectId] }),
  });
}

export function useDeleteProjectTask(projectId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteProjectTask(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projectTasks", projectId] }),
  });
}

export const useProjectReadiness = (projectId: number) =>
  useQuery({
    queryKey: keys.projectReadiness(projectId),
    queryFn: () => api.getProjectReadiness(projectId),
  });
