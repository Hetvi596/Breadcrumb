"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Github, PackageOpen, RefreshCw, ShieldAlert, Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { Button, Empty, ErrorBox, Label, PageTitle, Panel, StatusChip, TrailLoader } from "@/components/ui/kit";
import { api, LAYER_LABEL, post, type Repo } from "@/lib/api";
import { useRepos } from "@/lib/hooks";
import { useWorkspace } from "@/lib/store";

export default function Repositories() {
  const repos = useRepos();
  const qc = useQueryClient();
  const { repoId, setRepo } = useWorkspace();
  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("");
  const [syncBranch, setSyncBranch] = useState("");
  const [memberName, setMemberName] = useState("");
  const [confirm, setConfirm] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["repos"] });
  const demo = useMutation({ mutationFn: () => post<Repo>("/demo/load"), onSuccess: (r) => { setRepo(r.id); refresh(); } });
  const connect = useMutation({ mutationFn: () => post<Repo>("/repos", { url: url.trim(), branch: branch.trim() || null }), onSuccess: (r) => { setRepo(r.id); setUrl(""); refresh(); } });
  const upload = useMutation({
    mutationFn: (f: File) => { const fd = new FormData(); fd.append("file", f); return api<Repo>("/repos/upload", { method: "POST", body: fd }); },
    onSuccess: (r) => { setRepo(r.id); refresh(); },
  });
  const analyze = useMutation({ mutationFn: (id: number) => post<Repo>(`/repos/${id}/analyze`), onSuccess: refresh });
  const sync = useMutation({ mutationFn: (id: number) => post<Repo>(`/repos/${id}/sync`, { branch: syncBranch.trim() || null }), onSuccess: () => { setSyncBranch(""); refresh(); qc.invalidateQueries({ queryKey: ["repo"] }); } });
  const remove = useMutation({ mutationFn: (id: number) => api<void>(`/repos/${id}`, { method: "DELETE" }), onSuccess: () => { setConfirm(null); refresh(); } });
  const selected = repos.data?.find((r) => r.id === repoId) ?? repos.data?.[0];
  const detail = useQuery({ queryKey: ["repo", selected?.id, selected?.status], queryFn: () => api<Repo>(`/repos/${selected!.id}`), enabled: !!selected });
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<{ id: number; name: string }>("/auth/me") });
  const members = useQuery({ queryKey: ["members", selected?.id], queryFn: () => api<Array<{ id: number; name: string; role: string }>>(`/repos/${selected!.id}/members`), enabled: !!selected });
  const addMember = useMutation({ mutationFn: () => post(`/repos/${selected!.id}/members`, { name: memberName.trim() }), onSuccess: () => { setMemberName(""); qc.invalidateQueries({ queryKey: ["members", selected?.id] }); } });
  const removeMember = useMutation({ mutationFn: (id: number) => api(`/repos/${selected!.id}/members/${id}`, { method: "DELETE" }), onSuccess: () => qc.invalidateQueries({ queryKey: ["members", selected?.id] }) });

  return (
    <>
      <PageTitle eyebrow="Repositories" title="Connect and analyse code">
        GitHub repositories and ZIP archives are analysed statically. Private GitHub access requires a backend token. Imported code runs only when the container sandbox is configured.
      </PageTitle>
      <div className="grid gap-5 lg:grid-cols-3">
        <Panel className="p-5">
          <div className="flex items-center gap-2 text-amber"><PackageOpen size={18} /><Label>Demo workspace</Label></div>
          <p className="mt-2 text-sm text-mute">A layered Python order service with its own tests. Breadcrumb analyses it, generates and certifies 16 tasks, and can run agents on it.</p>
          <Button className="mt-4" onClick={() => demo.mutate()} disabled={demo.isPending}>{demo.isPending ? "Loading…" : "Load demo workspace"}</Button>
          {demo.error && <div className="mt-3"><ErrorBox error={demo.error} /></div>}
        </Panel>
        <Panel className="p-5">
          <div className="flex items-center gap-2 text-amber"><Github size={18} /><Label>Public GitHub repository</Label></div>
          <form className="mt-3 flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); connect.mutate(); }}>
            <label className="sr-only" htmlFor="repo-url">Repository URL</label>
            <input id="repo-url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com/owner/project" className="rounded-xl border border-line bg-night px-3 py-2 text-sm outline-none focus:border-amber" />
            <label className="sr-only" htmlFor="repo-branch">Branch</label>
            <input id="repo-branch" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="Branch (optional)" className="rounded-xl border border-line bg-night px-3 py-2 text-sm outline-none focus:border-amber" />
            <Button type="submit" disabled={connect.isPending || !url}>{connect.isPending ? "Cloning…" : "Connect repository"}</Button>
          </form>
          {connect.error && <div className="mt-3"><ErrorBox error={connect.error} /></div>}
          <p className="mt-2 text-xs text-mute">Private GitHub links work when BREADCRUMB_GITHUB_TOKEN is configured on the backend.</p>
        </Panel>
        <Panel className="p-5">
          <div className="flex items-center gap-2 text-amber"><Upload size={18} /><Label>ZIP archive</Label></div>
          <p className="mt-2 text-sm text-mute">Up to 100 MB. Archives with path traversal, links or excessive size are rejected.</p>
          <input ref={fileRef} type="file" accept=".zip" className="sr-only" id="zip" onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])} />
          <Button className="mt-4" variant="ghost" onClick={() => fileRef.current?.click()} disabled={upload.isPending}>{upload.isPending ? "Uploading…" : "Choose a .zip file"}</Button>
          {upload.error && <div className="mt-3"><ErrorBox error={upload.error} /></div>}
        </Panel>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
        <Panel className="p-4">
          <Label>Connected repositories</Label>
          {repos.isLoading && <TrailLoader label="Loading" />}
          {repos.data?.length === 0 && <p className="mt-2 text-sm text-mute">None yet.</p>}
          <ul className="mt-2 flex flex-col gap-2">
            {repos.data?.map((r) => (
              <li key={r.id}>
                <button onClick={() => setRepo(r.id)} aria-current={selected?.id === r.id} className={`w-full rounded-xl border p-3 text-left ${selected?.id === r.id ? "border-amber bg-amber/10" : "border-line hover:border-amber/60"}`}>
                  <span className="flex items-center justify-between gap-2"><span className="font-cond text-[1.02rem] text-ivory">{r.name}</span><StatusChip status={r.status} /></span>
                  <span className="mt-1 block font-cond text-xs text-mute">{r.source} · {r.trusted ? "trusted" : "untrusted"} · {Object.keys(r.languages).join(", ") || "languages pending"}</span>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
        {selected ? (
          <Panel className="p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><Label>{selected.source}</Label><h2 className="font-serif text-3xl font-semibold italic">{selected.name}</h2>
                <p className="code-mono text-xs text-mute">{selected.branch} @ {selected.commit?.slice(0, 12) ?? "unversioned"}{selected.pinned ? " (pinned)" : ""}</p></div>
              <div className="flex gap-2">
                <Button variant="ghost" onClick={() => analyze.mutate(selected.id)} disabled={analyze.isPending || ["analysing", "generating", "certifying"].includes(selected.status)}><RefreshCw size={15} />Re-analyse</Button>
                {selected.source === "github" && <Button variant="ghost" onClick={() => sync.mutate(selected.id)} disabled={sync.isPending || ["analysing", "generating", "certifying"].includes(selected.status)}><RefreshCw size={15} />{sync.isPending ? "Syncing…" : "Sync latest"}</Button>}
                {confirm === selected.id ? (
                  <span className="flex items-center gap-2 text-sm"><span className="text-mute">Remove repository, its tasks and runs?</span>
                    <Button variant="danger" onClick={() => remove.mutate(selected.id)} disabled={remove.isPending}>Remove</Button><Button variant="ghost" onClick={() => setConfirm(null)}>Keep</Button></span>
                ) : <Button variant="danger" onClick={() => setConfirm(selected.id)}><Trash2 size={15} />Remove</Button>}
              </div>
            </div>
            {!selected.can_execute && <p className="mt-3 flex items-start gap-2 rounded-xl border border-amber/40 bg-amber/5 px-3 py-2 text-sm text-champagne"><ShieldAlert size={16} className="mt-0.5 shrink-0" />Static analysis only: this repository is untrusted and container isolation is unavailable, so runtime tracing and agent runs are disabled.</p>}
            {selected.analysis?.error && <div className="mt-3"><ErrorBox error={selected.analysis.error} /></div>}
            {remove.error && <div className="mt-3"><ErrorBox error={remove.error} /></div>}
            {analyze.error && <div className="mt-3"><ErrorBox error={analyze.error} /></div>}
            {sync.error && <div className="mt-3"><ErrorBox error={sync.error} /></div>}
            {selected.source === "github" && <label className="mt-3 block text-sm text-mute">Sync a branch (leave blank for {selected.branch})<input value={syncBranch} onChange={(e) => setSyncBranch(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-night px-3 py-2 text-ivory" placeholder="Branch name" /></label>}
            {selected.stats ? (
              <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {[["Files", selected.stats.files], ["Modules", selected.stats.modules], ["Symbols", selected.stats.symbols], ["Data paths", selected.stats.data_paths],
                  ["Parse coverage", `${Math.round(selected.stats.parse_coverage * 100)}%`], ["Runtime-verified calls", selected.stats.runtime.executed ? `${selected.stats.runtime.call_edges_verified}/${selected.stats.runtime.call_edges}` : "not run"],
                  ["Languages", Object.entries(selected.stats.languages).map(([k, v]) => `${k} ${v}`).join(", ")], ["Last analysis", selected.last_analysis_at ? new Date(selected.last_analysis_at).toLocaleString() : "–"]].map(([k, v]) => (
                  <div key={String(k)} className="rounded-xl border border-line bg-night/60 p-3"><dt className="font-cond text-xs text-mute">{k}</dt><dd className="mt-0.5 font-cond text-lg text-ivory">{String(v)}</dd></div>
                ))}
              </dl>
            ) : <div className="mt-6"><TrailLoader label={`Analysis ${selected.analysis?.stage ?? "pending"}`} /></div>}
            {selected.stats && <p className="mt-4 text-sm text-mute">Detected layers: {selected.stats.layers.map((l) => LAYER_LABEL[l] ?? l).join(", ") || "none"}</p>}
            {selected.stats?.runtime.skipped_reason && <p className="mt-1 text-sm text-mute">{selected.stats.runtime.skipped_reason}</p>}
            <div className="mt-5">
              <Label>Project members</Label>
              <ul className="mt-2 text-sm text-champagne">{members.data?.map(member => <li key={member.id} className="flex items-center justify-between py-1">{member.name} · {member.role}{member.role !== "owner" && me.data?.id === selected.owner_id && <button className="text-bad hover:underline" onClick={() => removeMember.mutate(member.id)}>Remove</button>}</li>)}</ul>
              {me.data?.id === selected.owner_id && <form className="mt-2 flex gap-2" onSubmit={e => { e.preventDefault(); addMember.mutate(); }}><input aria-label="Team member username" value={memberName} onChange={e => setMemberName(e.target.value)} placeholder="Username" className="min-w-0 flex-1 rounded-xl border border-line bg-night px-3 py-2 text-ivory" /><Button type="submit" disabled={!memberName.trim() || addMember.isPending}>Share</Button></form>}
              {addMember.error && <ErrorBox error={addMember.error} />}{removeMember.error && <ErrorBox error={removeMember.error} />}
            </div>
            <div className="mt-5">
              <Label>Analysis history</Label>
              <ul className="mt-2 divide-y divide-line/60 text-sm">
                {detail.data?.history?.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span>#{h.id} · {new Date(h.created_at).toLocaleString()}</span><span className="text-mute">{h.stats?.files ?? "–"} files · {h.stats?.data_paths ?? "–"} paths</span><StatusChip status={h.status} /></li>
                ))}
              </ul>
            </div>
          </Panel>
        ) : <Empty title="No repository selected" />}
      </div>
    </>
  );
}
