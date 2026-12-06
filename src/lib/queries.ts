import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./ipc";
import type { Annotation, AnnotationInput, Item, ItemFilter, ItemNote, Settings } from "./types";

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
};

export const useLibrary = () => useQuery({ queryKey: keys.library, queryFn: api.currentLibrary });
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
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["items"] }),
      qc.invalidateQueries({ queryKey: ["item"] }),
      qc.invalidateQueries({ queryKey: keys.tags }),
      qc.invalidateQueries({ queryKey: keys.collections }),
      qc.invalidateQueries({ queryKey: keys.library }),
    ]);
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
