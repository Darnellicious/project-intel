import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BacklogRow, Overview, ProjectDetail, ProjectNotes, ProjectsConfig, UserState } from "../../shared/types.ts";

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `HTTP ${res.status}`);
  return data as T;
}

const POLL = 12_000;

export const useOverview = () =>
  useQuery({ queryKey: ["overview"], queryFn: () => req<Overview>("GET", "/api/overview"), refetchInterval: POLL });
export const useBacklog = () =>
  useQuery({ queryKey: ["backlog"], queryFn: () => req<BacklogRow[]>("GET", "/api/backlog"), refetchInterval: POLL });
export const useProject = (id: string) =>
  useQuery({ queryKey: ["project", id], queryFn: () => req<ProjectDetail>("GET", `/api/project/${encodeURIComponent(id)}`), refetchInterval: POLL });
export const useProjectNotes = (id: string) =>
  useQuery({ queryKey: ["project-notes", id], queryFn: () => req<ProjectNotes>("GET", `/api/project/${encodeURIComponent(id)}/notes`) });
export const useConfig = () =>
  useQuery({ queryKey: ["config"], queryFn: () => req<ProjectsConfig & { dataDir: string }>("GET", "/api/projects") });

function useInvalidateAll() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

export function useSetItemState() {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { key: string; state: UserState | null; until?: string }) => req("POST", "/api/item-state", v),
    onSuccess: inv,
  });
}

export function useReorderItem() {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (v: { key: string; targetKey: string; position: "before" | "after" }) =>
      req("POST", "/api/item-order", v),
    onSuccess: inv,
  });
}

export function useRefresh() {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (projectIds?: string[]) => req<{ projectIds: string[] }>("POST", "/api/refresh", { projectIds }),
    onSuccess: inv,
  });
}

export function useFollowUp() {
  return useMutation({ mutationFn: (key: string) => req("POST", "/api/follow-up", { key }) });
}

export function useBacklogDraft() {
  return useMutation({ mutationFn: (key: string) => req("POST", "/api/backlog-draft", { key }) });
}

export function useSaveConfig() {
  const inv = useInvalidateAll();
  return useMutation({ mutationFn: (cfg: ProjectsConfig) => req<ProjectsConfig>("PUT", "/api/projects", cfg), onSuccess: inv });
}

export function useSaveProjectNotes(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => req<ProjectNotes>("PUT", `/api/project/${encodeURIComponent(id)}/notes`, { text }),
    onSuccess: (notes) => qc.setQueryData(["project-notes", id], notes),
  });
}
