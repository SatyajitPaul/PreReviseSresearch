import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./ipc";
import type { ItemFilter, Settings } from "./types";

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
