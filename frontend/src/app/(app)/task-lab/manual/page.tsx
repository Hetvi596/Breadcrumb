"use client";
import { useState } from "react";
import Link from "next/link";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { ErrorBox, PageTitle, Panel } from "@/components/ui/kit";
import { post, type Task } from "@/lib/api";
import { useCurrentRepo } from "@/lib/hooks";

const input = "mt-1 w-full rounded-xl border border-line bg-night px-3 py-2 text-ivory";

export default function ManualTaskPage() {
  const router = useRouter();
  const { repo } = useCurrentRepo();
  const [title, setTitle] = useState("");
  const [instruction, setInstruction] = useState("");
  const [category, setCategory] = useState("custom");
  const [layers, setLayers] = useState("");
  const [layerFiles, setLayerFiles] = useState("{}");
  const [referenceFiles, setReferenceFiles] = useState("{}");
  const [hiddenTests, setHiddenTests] = useState("");
  const [parseError, setParseError] = useState("");
  const create = useMutation({
    mutationFn: () => post<Task>("/tasks/manual", { repo_id: repo!.id, title, instruction, category,
      required_layers: layers.split(",").map(x => x.trim()).filter(Boolean), layer_files: JSON.parse(layerFiles),
      reference_files: JSON.parse(referenceFiles), hidden_tests: hiddenTests }),
    onSuccess: () => router.push("/task-lab"),
  });
  return <>
    <PageTitle eyebrow="Task Lab" title="Create a custom Python task">Supply the complete changed source files and private pytest checks. Certification runs the reference, regressions, layer omission checks, and a repeat with a second seed.</PageTitle>
    <Link href="/task-lab" className="text-amber hover:underline">← Back to Task Lab</Link>
    <Panel className="mt-4 max-w-3xl p-6">
      <p className="mb-4 text-sm text-mute">Requires a ready container sandbox. Hidden tests should define test_&lt;layer&gt;__... for every layer and test_integration__...; use BREADCRUMB_SEED for varied inputs.</p>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); try { JSON.parse(layerFiles); JSON.parse(referenceFiles); setParseError(""); create.mutate(); } catch { setParseError("Layer files and reference files must be valid JSON objects."); } }}>
        <label className="block text-sm">Title<input className={input} required minLength={5} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label className="block text-sm">Instructions<textarea className={input} required minLength={10} rows={4} value={instruction} onChange={e => setInstruction(e.target.value)} /></label>
        <label className="block text-sm">Category<input className={input} required value={category} onChange={e => setCategory(e.target.value)} /></label>
        <label className="block text-sm">Required layers, comma separated<input className={input} required placeholder="api,business,database" value={layers} onChange={e => setLayers(e.target.value)} /></label>
        <label className="block text-sm">Layer to changed files, JSON<textarea className={`${input} font-mono text-xs`} required rows={4} value={layerFiles} onChange={e => setLayerFiles(e.target.value)} /></label>
        <label className="block text-sm">Complete reference source for each changed file, JSON<textarea className={`${input} font-mono text-xs`} required rows={8} value={referenceFiles} onChange={e => setReferenceFiles(e.target.value)} /></label>
        <label className="block text-sm">Private pytest tests<textarea className={`${input} font-mono text-xs`} required rows={10} value={hiddenTests} onChange={e => setHiddenTests(e.target.value)} /></label>
        {parseError && <p role="alert" className="text-bad">{parseError}</p>}
        {create.error && <ErrorBox error={create.error} />}
        <button type="submit" disabled={!repo || create.isPending} className="rounded-xl bg-amber px-5 py-2 font-semibold text-night disabled:opacity-60">{create.isPending ? "Submitting…" : "Create and certify task"}</button>
      </form>
    </Panel>
  </>;
}
