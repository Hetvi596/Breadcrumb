"use client";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, FileSearch, Pause, Pencil, Play, RotateCcw, Search, TestTube2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CodeLines } from "@/components/CodeLines";
import { SourceViewer } from "@/components/SourceViewer";
import { DemoBadge, Empty, ErrorBox, Label, PageTitle, Panel, StatusChip, TrailLoader } from "@/components/ui/kit";
import { api, LAYER_LABEL, type AgentEvent, type Run } from "@/lib/api";
import { useCurrentRepo, useRun, useRuns, useHydrated } from "@/lib/hooks";

const LANES = ["api", "validation", "business", "data_access", "models", "reporting"];
const ACTION_ICON: Record<string, React.ReactNode> = { file_read: <FileSearch size={14} />, file_edit: <Pencil size={14} />, search: <Search size={14} />, test_run: <TestTube2 size={14} />, test_passed: <TestTube2 size={14} />, test_failed: <TestTube2 size={14} /> };
const ACTION_LABEL: Record<string, string> = { file_list: "Listed files", file_read: "Read file", search: "Searched", file_edit: "Edited file", test_run: "Ran tests", test_passed: "Test passed", test_failed: "Test failed", submit: "Submitted", message: "Note", command: "Command" };

function useReplay(runId: number | null) {
  const run = useRun(runId);
  const events = useQuery({ queryKey: ["events", runId, run.data?.status], queryFn: () => api<AgentEvent[]>(`/evaluations/${runId}/events`), enabled: !!runId });
  return { run: run.data, events: events.data ?? [], loading: run.isLoading || events.isLoading, error: run.error ?? events.error };
}

/** Large trail map: files in architectural lanes, the expected path dashed, the observed trail drawn as it happened. */
function TrailMap({ run, events, step, files, compact = false }: { run: Run; events: AgentEvent[]; step: number; files: Array<{ path: string; layer: string }>; compact?: boolean }) {
  const W = 1000, H = compact ? 330 : 470;
  const required = new Set(run.required_files ?? []);
  const shown = events.slice(0, step);
  const touched = shown.filter((e) => e.path && (e.action === "file_read" || e.action === "file_edit"));
  const read = new Set(touched.filter((e) => e.action === "file_read").map((e) => e.path!));
  const edited = new Set(touched.filter((e) => e.action === "file_edit").map((e) => e.path!));
  const ended = step >= events.length && events.length > 0;
  const layerOf = new Map(files.map((f) => [f.path, f.layer]));
  const fileList = [...new Set([...files.filter((f) => LANES.includes(f.layer)).map((f) => f.path), ...required, ...touched.map((e) => e.path!)])];
  const pos = new Map<string, { x: number; y: number }>();
  LANES.forEach((lane, li) => {
    const inLane = fileList.filter((f) => (layerOf.get(f) ?? (f.includes("db") ? "data_access" : "other")) === lane).sort();
    inLane.forEach((f, i) => pos.set(f, { x: 90 + li * ((W - 180) / (LANES.length - 1)), y: H / 2 + (i - (inLane.length - 1) / 2) * (compact ? 64 : 84) }));
  });
  const expected = (run.expected_path ?? []).map((n) => n.split("::")[0]).filter((f, i, a) => a.indexOf(f) === i && pos.has(f));
  const curve = (pts: Array<{ x: number; y: number }>) => pts.map((p, i) => (i === 0 ? `M${p.x} ${p.y}` : `C${pts[i - 1].x + 60} ${pts[i - 1].y} ${p.x - 60} ${p.y} ${p.x} ${p.y}`)).join(" ");
  const trailPts = touched.map((e) => pos.get(e.path!)).filter(Boolean) as Array<{ x: number; y: number }>;
  const dedup = trailPts.filter((p, i) => i === 0 || p !== trailPts[i - 1]);
  const current = shown[shown.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Replay map at step ${step} of ${events.length}`}>
      <defs>
        <filter id="glow"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      {LANES.map((lane, li) => {
        const x = 90 + li * ((W - 180) / (LANES.length - 1));
        return (
          <g key={lane}>
            <line x1={x} x2={x} y1={34} y2={H - 14} stroke="#49351f" strokeDasharray="2 6" />
            <text x={x} y={22} textAnchor="middle" fontSize="14" fill="#ffb52e" fontFamily="Barlow Semi Condensed">{LAYER_LABEL[lane]}</text>
          </g>
        );
      })}
      {expected.length > 1 && <path d={curve(expected.map((f) => pos.get(f)!))} fill="none" stroke="#f5d394" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="6 7" />}
      {dedup.length > 1 && <motion.path key={dedup.length} d={curve(dedup)} fill="none" stroke="#ffb52e" strokeWidth="3" strokeLinecap="round" filter="url(#glow)" initial={{ pathLength: 0.85 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35 }} />}
      {fileList.filter((f) => pos.has(f)).map((f) => {
        const p = pos.get(f)!;
        const isReq = required.has(f);
        const wasEdited = edited.has(f), wasRead = read.has(f);
        const missed = ended && isReq && !wasEdited;
        const stroke = missed ? "#ef4444" : wasEdited ? "#57b965" : wasRead ? "#ffb52e" : isReq ? "#f5d394" : "#5d4c3a";
        const isCurrent = current?.path === f;
        return (
          <g key={f}>
            {isCurrent && <circle cx={p.x} cy={p.y} r="22" fill="#ffb52e" opacity="0.15"><animate attributeName="r" values="16;26;16" dur="1.4s" repeatCount="indefinite" /></circle>}
            <circle cx={p.x} cy={p.y} r={isReq ? 11 : 8} fill="#0d0a07" stroke={stroke} strokeWidth={isReq ? 3 : 2} strokeDasharray={isReq && !wasRead && !wasEdited && !missed ? "3 3" : undefined} />
            {missed && <text x={p.x} y={p.y + 4.5} textAnchor="middle" fontSize="12" fontWeight="700" fill="#ef4444">✕</text>}
            {wasEdited && !missed && <circle cx={p.x} cy={p.y} r="4" fill="#57b965" />}
            <text x={p.x} y={p.y + 27} textAnchor="middle" fontSize={compact ? 10 : 11.5} fill={isReq ? "#fff4e5" : "#afa396"} fontFamily="JetBrains Mono, monospace">{f.split("/").pop()}</text>
          </g>
        );
      })}
    </svg>
  );
}

function Controls({ step, setStep, total, playing, setPlaying, speed, setSpeed, events }: { step: number; setStep: (n: number) => void; total: number; playing: boolean; setPlaying: (b: boolean) => void; speed: number; setSpeed: (n: number) => void; events: AgentEvent[] }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="relative h-8">
        <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-line" />
        <div className="absolute left-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-gradient-to-r from-amber-deep to-amber" style={{ width: `${total ? (100 * step) / total : 0}%` }} />
        {events.map((e, i) => (
          <span key={e.id} title={`${e.seq}. ${ACTION_LABEL[e.action] ?? e.action} ${e.path ?? ""}`} className={`absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded-full ${!e.ok || e.action === "test_failed" ? "bg-bad" : e.action === "file_edit" ? "bg-ok" : "bg-champagne/60"}`} style={{ left: `${total ? (100 * (i + 1)) / total : 0}%` }} />
        ))}
        <input type="range" min={0} max={total} value={step} onChange={(e) => { setPlaying(false); setStep(Number(e.target.value)); }} aria-label="Replay position" className="absolute inset-0 w-full cursor-pointer opacity-0" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button aria-label="Restart" onClick={() => { setStep(0); setPlaying(true); }} className="grid h-9 w-9 place-items-center rounded-full border border-line hover:border-amber"><RotateCcw size={16} /></button>
        <button aria-label="Step back" onClick={() => { setPlaying(false); setStep(Math.max(0, step - 1)); }} className="grid h-9 w-9 place-items-center rounded-full border border-line hover:border-amber"><ChevronLeft size={17} /></button>
        <button aria-label={playing ? "Pause" : "Play"} onClick={() => { if (step >= total) setStep(0); setPlaying(!playing); }} className="btn-amber grid h-11 w-11 place-items-center rounded-full">{playing ? <Pause size={18} /> : <Play size={18} />}</button>
        <button aria-label="Step forward" onClick={() => { setPlaying(false); setStep(Math.min(total, step + 1)); }} className="grid h-9 w-9 place-items-center rounded-full border border-line hover:border-amber"><ChevronRight size={17} /></button>
        <label className="ml-2 flex items-center gap-2 font-cond text-sm text-mute">Speed
          <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="rounded-lg border border-line bg-night px-2 py-1 text-ivory">{[0.5, 1, 2, 4].map((s) => <option key={s} value={s}>{s}×</option>)}</select>
        </label>
        <span className="ml-auto font-cond text-sm text-mute">Step {step} of {total}</span>
      </div>
    </div>
  );
}

function ReplayInner() {
  const params = useSearchParams();
  const router = useRouter();
  const hydrated = useHydrated();
  const { repo, pending: repoPending } = useCurrentRepo();
  const runs = useRuns(repo?.id);
  const done = (runs.data?.items ?? []).filter((r) => r.status === "done");
  const runId = params.get("run") ? Number(params.get("run")) : done[0]?.id ?? null;
  const compareId = params.get("compare") ? Number(params.get("compare")) : null;
  const A = useReplay(runId);
  const B = useReplay(compareId);
  const tree = useQuery({ queryKey: ["tree", repo?.id, repo?.analysis?.id], queryFn: () => api<{ files: Array<{ path: string; layer: string }> }>(`/repos/${repo!.id}/tree`), enabled: !!repo });
  const total = Math.max(A.events.length, compareId ? B.events.length : 0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [focus, setFocus] = useState<AgentEvent | null>(null);
  useEffect(() => { setStep(0); setPlaying(true); setFocus(null); }, [runId, compareId]);
  useEffect(() => {
    if (!playing || total === 0) return; // wait for events to load before deciding the replay has ended
    if (step >= total) { setPlaying(false); return; }
    const id = setTimeout(() => setStep((s) => s + 1), 650 / speed);
    return () => clearTimeout(id);
  }, [playing, step, total, speed]);
  const current = focus ?? A.events[Math.min(step, A.events.length) - 1] ?? null;
  const diff = useQuery({ queryKey: ["diff", runId, current?.id], queryFn: () => api<string>(`/evaluations/${runId}/events/${current!.id}/diff`), enabled: !!current?.has_diff });
  const files = tree.data?.files ?? [];
  const bStep = compareId && total ? Math.round((step / total) * B.events.length) : 0;

  if (!hydrated || !repo) return !hydrated || repoPending ? <TrailLoader label="Loading the workspace" /> : <Empty title="No repository yet">Load the demo first.</Empty>;
  if (runs.isLoading) return <TrailLoader label="Loading runs" />;
  if (!runId) return <Empty title="No recorded runs yet" action={<Link href="/evaluations" className="btn-amber rounded-full px-5 py-2 font-cond font-semibold">Run an evaluation</Link>}>Every evaluation records the agent&apos;s actions so they can be replayed here.</Empty>;
  const run = A.run;
  return (
    <>
      <PageTitle vt="vt-replay-title" eyebrow="Agent Replay" title="Follow the agent's trail"
        right={
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1"><Label>Run</Label>
              <select value={runId ?? ""} onChange={(e) => router.push(`/replay?run=${e.target.value}${compareId ? `&compare=${compareId}` : ""}`)} className="rounded-xl border border-line bg-night px-3 py-2 text-sm">
                {done.map((r) => <option key={r.id} value={r.id}>#{r.id} {r.agent.name} · {r.task_title}</option>)}
              </select></label>
            <label className="flex flex-col gap-1"><Label>Compare with</Label>
              <select value={compareId ?? ""} onChange={(e) => router.push(`/replay?run=${runId}${e.target.value ? `&compare=${e.target.value}` : ""}`)} className="rounded-xl border border-line bg-night px-3 py-2 text-sm">
                <option value="">No comparison</option>
                {done.filter((r) => r.id !== runId).map((r) => <option key={r.id} value={r.id}>#{r.id} {r.agent.name} · {r.mode === "graph_assisted" ? "graph" : "standard"}</option>)}
              </select></label>
          </div>
        }>
        Every point on the trail is an operation the agent actually performed. Red checkpoints are files the task required that the agent never changed.
      </PageTitle>
      {A.error && <ErrorBox error={A.error} />}
      {!run ? <TrailLoader label="Loading replay" /> : (
        <div className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_440px]">
          <div className="flex flex-col gap-5">
            <div className={`grid gap-5 ${compareId ? "lg:grid-cols-2" : ""}`}>
              {[{ r: run, ev: A.events, s: Math.min(step, A.events.length) }, ...(compareId && B.run ? [{ r: B.run, ev: B.events, s: bStep }] : [])].map(({ r, ev, s }) => (
                <Panel key={r.id} className="p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="font-cond text-lg text-ivory">#{r.id} {r.agent.name}</span>
                    <span className="font-cond text-sm text-mute">{r.mode === "graph_assisted" ? "graph-assisted" : "standard"}</span>
                    {!r.agent.is_ai_model && <DemoBadge />}
                    <span className="ml-auto">{s >= ev.length ? (r.success ? <StatusChip status="done" /> : <span className="flex items-center gap-1 font-cond text-bad"><XCircle size={15} />not solved · {r.layer_score}%</span>) : <StatusChip status="running" />}</span>
                  </div>
                  <TrailMap run={r} events={ev} step={s} files={files} compact={!!compareId} />
                </Panel>
              ))}
            </div>
            <Panel className="p-4"><Controls step={step} setStep={(n) => { setStep(n); setFocus(null); }} total={total} playing={playing} setPlaying={setPlaying} speed={speed} setSpeed={setSpeed} events={A.events} /></Panel>
            <Panel className="p-4">
              <Label>Event timeline</Label>
              <ol className="mt-2 grid max-h-72 gap-1 overflow-auto sm:grid-cols-2">
                {A.events.map((e, i) => (
                  <li key={e.id}>
                    <button onClick={() => { setPlaying(false); setStep(i + 1); setFocus(e); }} aria-current={current?.id === e.id}
                      className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition ${current?.id === e.id ? "bg-amber/15 ring-1 ring-amber/60" : i < step ? "text-ivory hover:bg-ember" : "text-mute hover:bg-ember"}`}>
                      <span className="w-6 text-right font-cond text-amber/70">{e.seq}</span>
                      <span className={!e.ok || e.action === "test_failed" ? "text-bad" : e.action === "file_edit" ? "text-ok" : "text-champagne"}>{ACTION_ICON[e.action] ?? <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" />}</span>
                      <span className="truncate">{ACTION_LABEL[e.action] ?? e.action} <span className="code-mono text-[11.5px] text-mute">{e.path ?? e.symbol ?? ""}</span></span>
                    </button>
                  </li>
                ))}
              </ol>
            </Panel>
          </div>
          <div className="flex flex-col gap-5">
            <Panel className="p-4">
              <Label>Selected event</Label>
              {current ? (
                <div className="mt-2 flex flex-col gap-2 text-sm">
                  <p className="font-cond text-lg text-ivory">{current.seq}. {ACTION_LABEL[current.action] ?? current.action}</p>
                  <p className="text-mute">Tool <span className="code-mono text-champagne">{current.tool}</span>{current.path && <> · <span className="code-mono text-champagne">{current.path}</span></>} · {new Date(current.ts).toLocaleTimeString()}</p>
                  <p className={current.ok ? "text-ivory/90" : "text-bad"}>{current.result}</p>
                  {current.has_diff && (diff.data ? <CodeLines code={diff.data} diff className="max-h-80" /> : <TrailLoader label="Loading the diff" />)}
                  {!current.has_diff && current.path && current.action === "file_read" && <SourceViewer repoId={repo.id} path={current.path} height={300} />}
                </div>
              ) : <p className="mt-2 text-sm text-mute">Press play or pick an event.</p>}
            </Panel>
            <Panel className="p-4">
              <Label>Failure diagnosis</Label>
              {step < A.events.length ? <p className="mt-2 text-sm text-mute">The diagnosis appears when the replay reaches the end of the run.</p> :
                run.success ? <p className="mt-2 text-sm text-ok">Every required layer passed its hidden tests and no regressions were introduced.</p> : (
                  <ul className="mt-2 flex flex-col gap-3">
                    {(run.diagnosis ?? []).map((d, i) => (
                      <motion.li key={i} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.12 }} className="rounded-xl border border-bad/50 bg-bad/5 p-3 text-sm">
                        <p className="font-cond text-[1rem] text-ivory">{LAYER_LABEL[d.layer] ?? d.layer} layer failed</p>
                        <p className="mt-0.5 text-mute">{d.explanation}</p>
                        {d.evidence.length > 0 && <ul className="code-mono mt-2 space-y-1 text-[11.5px] text-bad/90">{d.evidence.map((ev) => <li key={ev}>{ev}</li>)}</ul>}
                      </motion.li>
                    ))}
                    {run.regression_ok === false && <li className="rounded-xl border border-bad/50 bg-bad/5 p-3 text-sm text-mute">Existing behaviour broke: {run.metrics?.regression_passed as number}/{run.metrics?.regression_total as number} baseline tests passed.</li>}
                  </ul>
                )}
              <p className="mt-3 text-xs text-mute">Diagnoses compare the task&apos;s required files with the recorded operations. They describe what the agent did, not what it was thinking.</p>
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

export default function ReplayPage() {
  return <Suspense fallback={<TrailLoader label="Loading" />}><ReplayInner /></Suspense>;
}
