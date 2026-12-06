"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderPlus, Github, Upload, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, ErrorBox } from "@/components/ui/kit";
import { api, post, type Repo } from "@/lib/api";
import { parseRepoUrl } from "@/lib/repoUrl";
import { useWorkspace } from "@/lib/store";

const field = "mt-1.5 w-full rounded-xl border border-line bg-night px-3.5 py-2.5 text-[0.95rem] text-ivory outline-none placeholder:text-faint focus:border-amber";

/** Opens the New project dialog, which is mounted once in the app layout. */
export function NewProjectButton({ className = "" }: { className?: string }) {
  const open = useWorkspace((s) => s.setNewProject);
  return <Button onClick={() => open(true)} className={className}><FolderPlus size={17} />New project</Button>;
}

/** Create a project from a public repository link or a ZIP of the code. */
export function NewProjectDialog() {
  const { newProject, setNewProject, setRepo } = useWorkspace();
  const ref = useRef<HTMLDialogElement>(null);
  const qc = useQueryClient();
  const router = useRouter();
  const [source, setSource] = useState<"link" | "zip">("link");
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [branch, setBranch] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const parsed = parseRepoUrl(link);

  const create = useMutation({
    mutationFn: () => {
      if (source === "link") return post<Repo>("/repos", { url: parsed!.url, branch: branch.trim() || parsed!.branch, name: name.trim() || null });
      const fd = new FormData();
      fd.append("file", file!);
      if (name.trim()) fd.append("name", name.trim());
      return api<Repo>("/repos/upload", { method: "POST", body: fd });
    },
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["repos"] });
      setRepo(r.id);
      setNewProject(false);
      setName(""); setLink(""); setBranch(""); setFile(null);
      router.push("/command");
    },
  });
  const { reset } = create;

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (newProject && !d.open) { reset(); d.showModal(); }
    if (!newProject && d.open) d.close();
  }, [newProject, reset]);

  const ready = source === "link" ? !!parsed : !!file;
  return (
    <dialog ref={ref} aria-labelledby="new-project-title" onClose={() => setNewProject(false)}
      className="m-auto w-[min(540px,calc(100vw-32px))] overflow-visible bg-transparent p-0 text-ivory backdrop:bg-black/70 backdrop:backdrop-blur-sm">
      <form className="widget p-6" onSubmit={(e) => { e.preventDefault(); if (ready && !create.isPending) create.mutate(); }}>
        <div className="flex items-start justify-between gap-4">
          <h2 id="new-project-title" className="font-serif text-[2rem] font-bold italic leading-tight">New project</h2>
          <button type="button" aria-label="Close" onClick={() => setNewProject(false)} className="grid h-9 w-9 place-items-center rounded-full border border-line text-champagne hover:border-amber hover:text-amber"><X size={17} /></button>
        </div>

        <div role="group" aria-label="Where is the code?" className="mt-4 grid grid-cols-2 gap-2">
          {([["link", "GitHub link", Github], ["zip", "ZIP file", Upload]] as const).map(([key, label, Icon]) => (
            <button key={key} type="button" aria-pressed={source === key} onClick={() => { setSource(key); reset(); }}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-cond font-semibold transition ${source === key ? "border-amber bg-amber/15 text-gold" : "border-line text-champagne hover:border-amber/60"}`}><Icon size={17} />{label}</button>
          ))}
        </div>

        {source === "link" ? (
          <>
            <label className="mt-4 block text-sm text-champagne">Repository link
              <input autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://github.com/owner/project" className={field} inputMode="url" autoComplete="off" spellCheck={false} />
            </label>
            {link.trim() && !parsed && <p role="alert" className="mt-1.5 text-sm text-bad">Paste the link to a repository, like github.com/owner/project.</p>}
            <label className="mt-3 block text-sm text-champagne">Branch (optional)
              <input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder={parsed?.branch ?? "Default branch"} className={field} autoComplete="off" spellCheck={false} />
            </label>
          </>
        ) : (
          <label className="mt-4 block text-sm text-champagne">ZIP of your code, up to 100 MB
            <input type="file" accept=".zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className={`${field} file:mr-3 file:rounded-full file:border-0 file:bg-amber file:px-3 file:py-1 file:font-semibold file:text-obsidian`} />
          </label>
        )}
        <label className="mt-3 block text-sm text-champagne">Project name (optional)
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={(source === "link" ? parsed?.name : file?.name.replace(/\.zip$/i, "")) ?? "Same as the repository"} className={field} autoComplete="off" />
        </label>

        <p className="mt-4 text-sm leading-relaxed text-mute">
          {source === "link" ? "Private GitHub links require BREADCRUMB_GITHUB_TOKEN on the backend. " : ""}
          Breadcrumb maps your code without running it. Generating tasks and evaluating agents works only on the demo project for now.
        </p>
        {create.error && <div className="mt-3"><ErrorBox error={create.error} /></div>}
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => setNewProject(false)}>Cancel</Button>
          <Button type="submit" disabled={!ready || create.isPending}>{create.isPending ? (source === "link" ? "Copying repository…" : "Uploading…") : "Create project"}</Button>
        </div>
      </form>
    </dialog>
  );
}
