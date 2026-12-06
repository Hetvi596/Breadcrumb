"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, GitBranch, Github } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api, post, type Repo } from "@/lib/api";
import { useCurrentRepo } from "@/lib/hooks";
import { useWorkspace } from "@/lib/store";

export function RepoPicker() {
  const { repo, repos, busy } = useCurrentRepo();
  const setRepo = useWorkspace((s) => s.setRepo);
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ["repo", repo?.id], queryFn: () => api<Repo>(`/repos/${repo!.id}`), enabled: !!repo });
  const branch = useMutation({
    mutationFn: (b: string) => post<Repo>(`/repos/${repo!.id}/branch`, { branch: b }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["repos"] }); qc.invalidateQueries({ queryKey: ["repo"] }); },
  });
  if (!repo) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="relative flex items-center rounded-full border border-line bg-night/80 pl-3 pr-8 hover:border-amber">
        <Github size={16} className="text-champagne" aria-hidden="true" />
        <span className="sr-only">Repository</span>
        <select title={repo.name} value={repo.id} onChange={(e) => setRepo(Number(e.target.value))} className="max-w-[112px] appearance-none truncate bg-transparent py-2 pl-2 font-cond text-[0.98rem] text-ivory outline-none">
          {(repos.data ?? []).map((r) => <option key={r.id} value={r.id} className="bg-night">{r.name}</option>)}
        </select>
        <ChevronDown size={15} className="pointer-events-none absolute right-3 text-mute" />
      </label>
      <label className="relative flex items-center rounded-full border border-line bg-night/80 pl-3 pr-8 hover:border-amber">
        <GitBranch size={16} className="text-champagne" aria-hidden="true" />
        <span className="sr-only">Branch</span>
        <select value={repo.branch} disabled={branch.isPending} onChange={(e) => branch.mutate(e.target.value)} className="max-w-[90px] appearance-none truncate bg-transparent py-2 pl-2 font-cond text-[0.98rem] text-ivory outline-none">
          {(detail.data?.branches ?? [repo.branch]).map((b) => <option key={b} value={b} className="bg-night">{b}</option>)}
        </select>
        <ChevronDown size={15} className="pointer-events-none absolute right-3 text-mute" />
      </label>
      <span className="flex items-center gap-1.5 font-cond text-[0.85rem] text-mute" title={repo.commit ?? ""}>
        <span className={`h-2 w-2 rounded-full ${busy ? "animate-pulse bg-amber" : repo.status === "error" ? "bg-bad" : "bg-ok"}`} />
        {busy ? `${repo.status} ${repo.analysis?.stage ?? ""}` : repo.status === "error" ? "analysis failed" : `connected · ${repo.commit?.slice(0, 7) ?? "unversioned"}`}
      </span>
    </div>
  );
}
