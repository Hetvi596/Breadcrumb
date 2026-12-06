"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { api, type Agent, type Overview, type Repo, type Run, type Task } from "./api";
import { useWorkspace } from "./store";

const BUSY = ["analysing", "generating", "certifying"];

export function useRepos() {
  return useQuery({ queryKey: ["repos"], queryFn: () => api<Repo[]>("/repos"), refetchInterval: (q) => (q.state.data?.some((r) => BUSY.includes(r.status)) ? 2500 : false) });
}

/** The selected repository, falling back to the first one available. */
export function useCurrentRepo() {
  const { repoId, setRepo } = useWorkspace();
  const repos = useRepos();
  const current = repos.data?.find((r) => r.id === repoId) ?? repos.data?.[0] ?? null;
  useEffect(() => {
    if (current && current.id !== repoId) setRepo(current.id);
  }, [current, repoId, setRepo]);
  return { repo: current, repos, pending: repos.isPending, busy: current ? BUSY.includes(current.status) : false };
}

/** Reload everything derived from a repository once its analysis finishes, so no page keeps results fetched half-way through. */
export function useRefreshAfterAnalysis() {
  const { repo, busy } = useCurrentRepo();
  const qc = useQueryClient();
  const was = useRef<{ id?: number; busy: boolean }>({ busy: false });
  useEffect(() => {
    if (was.current.id === repo?.id && was.current.busy && !busy) void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "repos" });
    was.current = { id: repo?.id, busy };
  }, [repo?.id, busy, qc]);
}

export function useOverview(repoId: number | null | undefined, busy: boolean) {
  return useQuery({ queryKey: ["overview", repoId], queryFn: () => api<Overview>(`/repos/${repoId}/overview`), enabled: !!repoId, refetchInterval: busy ? 3000 : false });
}

export function useTasks(repoId: number | null | undefined, busy = false) {
  return useQuery({ queryKey: ["tasks", repoId], queryFn: () => api<Task[]>(`/tasks?repo_id=${repoId}`), enabled: !!repoId,
    refetchInterval: (q) => (busy || q.state.data?.some((t) => t.status === "certifying") ? 3000 : false) });
}

export function useAgents() {
  return useQuery({ queryKey: ["agents"], queryFn: () => api<Agent[]>("/agents") });
}

export function useRuns(repoId: number | null | undefined) {
  return useQuery({ queryKey: ["runs", repoId], queryFn: () => api<{ items: Run[]; total: number }>(`/evaluations?repo_id=${repoId}&page_size=100`), enabled: !!repoId,
    refetchInterval: (q) => (q.state.data?.items.some((r) => r.status === "queued" || r.status === "running") ? 2000 : false) });
}

export function useRun(id: number | null | undefined) {
  return useQuery({ queryKey: ["run", id], queryFn: () => api<Run>(`/evaluations/${id}`), enabled: !!id,
    refetchInterval: (q) => (q.state.data && ["queued", "running"].includes(q.state.data.status) ? 1500 : false) });
}

const noop = () => () => {};
/** False on the server and during hydration, true afterwards: keeps the first client render identical to the server's. */
export function useHydrated() {
  return useSyncExternalStore(noop, () => true, () => false);
}
