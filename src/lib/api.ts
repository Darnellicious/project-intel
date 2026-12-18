import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BacklogRow, Overview, PackageRegistryConfiguration, ProjectDetail, ProjectNotes, ProjectsConfig, RefreshConfiguration, RefreshSettings, UserState } from "../../shared/types.ts";
import type { Discovery, SetupDetails } from "../../shared/discovery.ts";

/** An API failure with the HTTP status (0 when the server couldn't be reached). */
export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

// Plain-language fallback when the server gives no error message of its own.
export function statusMessage(status: number): string {
  if (status === 0) return "Can't reach the Project Intel server. Check that it's still running, then try again.";
  if (status === 404) return "That wasn't found. It may have been removed.";
  if (status === 409) return "Something else is already running. Wait for it to finish, then try again.";
  if (status >= 500) return "The Project Intel server hit an error. Try again, and check its log if it keeps happening.";
  return `The request failed (status ${status}).`;
}

export async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    // Keep the browser's own reason at the end, so the detail isn't lost.
    const detail = error instanceof Error && error.message ? ` (${error.message})` : "";
    throw new ApiError(`${statusMessage(0)}${detail}`, 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError((data as { error?: string }).error || statusMessage(res.status), res.status);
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

export const usePackageRegistry = () =>
  useQuery({ queryKey: ["package-registry"], queryFn: () => req<PackageRegistryConfiguration>("GET", "/api/package-registry") });

export function useSavePackageRegistry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (registry: string) => req<PackageRegistryConfiguration>("PUT", "/api/package-registry", { registry }),
    onSuccess: (result) => qc.setQueryData(["package-registry"], result),
  });
}

export const useRefreshSettings = () =>
  useQuery({ queryKey: ["refresh-settings"], queryFn: () => req<RefreshConfiguration>("GET", "/api/refresh-settings"), refetchInterval: POLL });

export function useSaveRefreshSettings() {
  const inv = useInvalidateAll();
  return useMutation({
    mutationFn: (settings: RefreshSettings) => req<RefreshConfiguration>("PUT", "/api/refresh-settings", settings),
    onSuccess: inv,
  });
}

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
  return useDraftRequest("/api/follow-up");
}

export function useBacklogDraft() {
  return useDraftRequest("/api/backlog-draft");
}

export interface DraftStatus {
  state: "pending" | "complete" | "error";
  output?: string;
  error?: string;
}

const draftQueryKey = (key: string) => ["draft-status", key] as const;

function useDraftRequest(endpoint: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (key: string) => req<{ output?: string }>("POST", endpoint, { key }),
    onMutate: (key) => qc.setQueryData<DraftStatus>(draftQueryKey(key), { state: "pending" }),
    onSuccess: (result, key) => qc.setQueryData<DraftStatus>(draftQueryKey(key), { state: "complete", output: result.output }),
    onError: (error, key) => qc.setQueryData<DraftStatus>(draftQueryKey(key), { state: "error", error: error.message }),
  });
}

export function useDraftStatus(key: string) {
  return useQuery<DraftStatus>({
    queryKey: draftQueryKey(key),
    queryFn: async () => ({ state: "complete" }),
    enabled: false,
    gcTime: Infinity,
  }).data;
}

export function useClearDraft() {
  const qc = useQueryClient();
  return (key: string) => qc.removeQueries({ queryKey: draftQueryKey(key), exact: true });
}

export function useSaveConfig() {
  const inv = useInvalidateAll();
  return useMutation({ mutationFn: (cfg: ProjectsConfig) => req<ProjectsConfig>("PUT", "/api/projects", cfg), onSuccess: inv });
}

export function useDiscovery(id?: string) {
  return useQuery({
    queryKey: ["discovery", id],
    queryFn: () => req<Discovery>("GET", `/api/discovery/${id}`),
    enabled: !!id,
    retry: false,
    refetchInterval: (query) => query.state.data?.state === "running" ? 1000 : false,
  });
}

export function useDiscoveryActions() {
  const qc = useQueryClient();
  const remember = async (job: Discovery) => {
    const queryKey = ["discovery", job.id];
    await qc.cancelQueries({ queryKey, exact: true });
    qc.setQueryData(queryKey, job);
  };
  const start = useMutation({
    mutationFn: (input: { requestId: string; prompt: string }) => req<Discovery>("POST", "/api/discovery", input),
    onSuccess: remember,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => req<Discovery>("POST", `/api/discovery/${id}/cancel`),
    onSuccess: remember,
  });
  const confirm = useMutation({
    mutationFn: ({ id, details }: { id: string; details: SetupDetails }) => req<Discovery>("POST", `/api/discovery/${id}/confirm`, details),
    onSuccess: async (job) => {
      await remember(job);
      void qc.invalidateQueries({ queryKey: ["config"] });
      void qc.invalidateQueries({ queryKey: ["overview"] });
    },
    onError: async (_error, { id }) => {
      await qc.invalidateQueries({ queryKey: ["discovery", id], exact: true });
    },
  });
  return { start, cancel, confirm };
}

export function useSaveProjectNotes(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) => req<ProjectNotes>("PUT", `/api/project/${encodeURIComponent(id)}/notes`, { text }),
    onSuccess: async (notes) => {
      await qc.cancelQueries({ queryKey: ["project-notes", id], exact: true });
      qc.setQueryData(["project-notes", id], notes);
    },
  });
}
