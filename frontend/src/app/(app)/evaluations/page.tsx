"use client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { CheckCircle2, Play, Square, Terminal, XCircle } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Button, DemoBadge, Empty, ErrorBox, PageTitle, Panel, StatusChip, TrailLoader } from "@/components/ui/kit";
import { LAYER_LABEL, post, streamUrl, type AgentEvent, type Run } from "@/lib/api";
import { useAgents, useCurrentRepo, useHydrated, useRun, useRuns, useTasks } from "@/lib/hooks";

const STAGES = ["Preparing environment", "Running agent", "Capturing actions", "Verifying implementation", "Generating results"];
const SHORT = ["Prepare", "Run agent", "Capture", "Verify", "Results"];

/** The pipeline as a trail; the pulse sits on the stage the backend reports, never ahead of it. */
function PipelineTrail({ run, stage }: { run: Run; stage: string }) {
  const done = run.status === "done";
  const failed = run.status === "failed" || run.status === "cancelled";
  const cur = done ? 5 : Math.max(0, STAGES.indexOf(stage || run.stage));
  const W = 900, pts = SHORT.map((_, i) => ({ x: 60 + i * ((W - 120) / 4), y: 40 }));
  const d = `M${pts[0].x} 40 L${pts[4].x} 40`;
  return (
    <svg viewBox={`0 0 ${W} 92`} className="w-full" role="img" aria-label={`Run progress: ${done ? "complete" : failed ? run.status : STAGES[cur]}`}>
      <defs><filter id="ptGlow"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
      <path d={d} stroke="#3a2a18" strokeWidth="3" strokeDasharray="4 6" />
      <motion.line x1={pts[0].x} y1={40} y2={40} x2={pts[0].x} stroke={failed ? "#ef4444" : "#ffb52e"} strokeWidth="3.5" filter="url(#ptGlow)" initial={{ x2: pts[0].x }} animate={{ x2: pts[Math.min(4, cur)].x }} transition={{ duration: 0.6 }} />
      {SHORT.map((s, i) => {
        const isDone = done || i < cur, now = !done && !failed && i === cur;
        const col = failed && i === cur ? "#ef4444" : isDone ? "#ffb52e" : now ? "#ffd36b" : "#5a4a38";
        return (
          <g key={s}>
            {now && <circle cx={pts[i].x} cy={40} r="14" fill="none" stroke="#ffb52e"><animate attributeName="r" values="14;26" dur="1.3s" repeatCount="indefinite" /><animate attributeName="opacity" values="0.8;0" dur="1.3s" repeatCount="indefinite" /></circle>}
            <circle cx={pts[i].x} cy={40} r="13" fill="#0d0a07" stroke={col} strokeWidth="3" filter={isDone || now ? "url(#ptGlow)" : undefined} />
            {isDone && <circle cx={pts[i].x} cy={40} r="5" fill="#fff4e5" />}
            <text x={pts[i].x} y={78} textAnchor="middle" fontSize="14" fill={isDone || now ? "#fff4e5" : "#8c8073"} fontFamily="Barlow Semi Condensed, sans-serif">{s}</text>
          </g>
        );
      })}
    </svg>
  );
}

function LayerOrbs({ run }: { run: Run }) {
  return (
    <div className="flex flex-wrap gap-3">
      {run.layers.map((l, i) => (
        <motion.div key={l.layer} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.08 * i }} className="flex flex-col items-center gap-1.5">
          <span className={`grid h-14 w-14 place-items-center rounded-full border-2 font-cond text-[0.95rem] font-semibold ${l.passed ? "border-ok bg-ok/10 text-ok shadow-[0_0_16px_-4px_#57b965]" : "border-bad bg-bad/10 text-bad shadow-[0_0_16px_-4px_#ef4444]"}`}>{l.tests_passed}/{l.tests_total}</span>
          <span className="font-cond text-xs text-mute">{LAYER_LABEL[l.layer] ?? l.layer}</span>
        </motion.div>
      ))}
    </div>
  );
}

function RunSummary({ run }: { run: Run }) {
  const m = run.metrics ?? {};
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        {run.status === "done" ? <span className={`font-serif text-[1.9rem] font-bold leading-none ${run.success ? "text-ok" : "text-bad"}`}>{run.success ? "Task solved" : "Task not solved"}</span> : <StatusChip status={run.status} />}
        {run.layer_score !== null && <span className="rounded-full border border-amber/30 px-3 py-0.5 font-cond text-champagne">Layer score {run.layer_score}%</span>}
        {!run.agent.is_ai_model && <DemoBadge />}
      </div>
      {run.error && <ErrorBox error={run.error} />}
      {run.layers.length > 0 && <LayerOrbs run={run} />}
      {run.status === "done" && (
        <dl className="grid grid-cols-3 gap-2 font-cond text-sm">
          {[["Hidden tests", `${m.hidden_tests_passed}/${m.hidden_tests_total}`], ["Regression", `${m.regression_passed}/${m.regression_total}`], ["Tool calls", m.tool_calls],
            ["Duration", `${m.duration_s}s`], ["Tokens", m.tokens_in == null ? "n/a" : `${m.tokens_in}/${m.tokens_out}`],
            ["Est. cost", m.cost_usd == null ? "n/a" : `$${Number(m.cost_usd).toFixed(4)}`], ["Tampering", run.tampering.length ? "flagged" : "none"]].map(([k, v]) => (
            <div key={String(k)} className="rounded-xl border border-amber/15 bg-night/60 px-3 py-2"><dt className="text-faint">{k}</dt><dd className="text-[1.05rem] text-ivory">{String(v)}</dd></div>
          ))}
        </dl>
      )}
      {run.diagnosis && run.diagnosis.length > 0 && (
        <div className="rounded-xl border border-bad/50 bg-bad/5 p-3">
          <span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-bad">Failure diagnosis</span>
          <ul className="mt-1.5 flex flex-col gap-1.5 text-sm">{run.diagnosis.map((d, i) => <li key={i}><span className="font-cond text-ivory">{LAYER_LABEL[d.layer] ?? d.layer}:</span> <span className="text-mute">{d.explanation}</span></li>)}</ul>
        </div>
      )}
      {run.status !== "queued" && <Link href={`/replay?run=${run.id}`} className="font-cond text-amber hover:underline">Open replay for run #{run.id}</Link>}
    </div>
  );
}

function Live({ runId }: { runId: number }) {
  const run = useRun(runId);
  const qc = useQueryClient();
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [stage, setStage] = useState("");
  useEffect(() => {
    setEvents([]);
    const es = new EventSource(streamUrl(`/evaluations/${runId}/stream`));
    es.addEventListener("agent_event", (e) => setEvents((xs) => [...xs, JSON.parse((e as MessageEvent).data)]));
    es.addEventListener("status", (e) => setStage(JSON.parse((e as MessageEvent).data).stage));
    es.addEventListener("complete", () => { es.close(); qc.invalidateQueries({ queryKey: ["run", runId] }); qc.invalidateQueries({ queryKey: ["runs"] }); qc.invalidateQueries({ queryKey: ["overview"] }); });
    es.onerror = () => es.close();
    return () => es.close();
  }, [runId, qc]);
  const cancel = useMutation({ mutationFn: () => post<Run>(`/evaluations/${runId}/cancel`), onSuccess: () => qc.invalidateQueries({ queryKey: ["run", runId] }) });
  const r = run.data;
  if (!r) return <TrailLoader label="Loading run" />;
  const active = ["queued", "running"].includes(r.status);
  return (
    <Panel className="p-5" vt="vt-evals">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">Run #{r.id}</span>
          <p className="font-serif text-[1.5rem] font-bold leading-tight">{r.task_title}</p>
          <p className="font-cond text-mute">{r.agent.name} · {r.mode === "graph_assisted" ? "graph-assisted" : "standard"}</p>
        </div>
        {active && <Button variant="danger" onClick={() => cancel.mutate()} disabled={cancel.isPending}><Square size={14} />Cancel run</Button>}
      </div>
      <div className="mt-2"><PipelineTrail run={r} stage={stage} /></div>
      <div className="mt-2 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div>
          <span className="flex items-center gap-2 font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber"><Terminal size={14} />Live log · {events.length} events</span>
          <ol className="code-mono mt-2 h-72 overflow-auto rounded-xl border border-amber/20 bg-[#0b0805] p-3 text-[12px] leading-relaxed shadow-[inset_0_0_30px_rgb(0_0_0/0.6)]" aria-live="polite">
            {events.length === 0 && <li className="text-faint">{active ? "Waiting for the first agent action…" : "Events are in the replay."}</li>}
            {events.map((e) => <li key={e.id} className={e.ok ? "text-ivory/90" : "text-bad"}><span className="text-amber/70">{String(e.seq).padStart(2, "0")}</span> <span className="text-champagne">{e.action.padEnd(11)}</span> {e.path ?? e.symbol ?? ""} <span className="text-faint">{e.result}</span></li>)}
            {active && <li className="text-amber"><span className="animate-pulse">▍</span></li>}
          </ol>
        </div>
        <RunSummary run={r} />
      </div>
    </Panel>
  );
}

function Step({ n, label, children, done }: { n: number; label: string; children: React.ReactNode; done: boolean }) {
  return (
    <div className="relative z-10 flex min-w-0 flex-1 flex-col gap-1.5">
      <span className="flex items-center gap-2 font-cond text-sm text-champagne"><span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${done ? "icon-orb" : "border border-amber/40 text-amber"}`}>{n}</span>{label}</span>
      {children}
    </div>
  );
}

function EvaluationsInner() {
  const params = useSearchParams();
  const hydrated = useHydrated();
  const { repo, pending: repoPending } = useCurrentRepo();
  const tasks = useTasks(repo?.id);
  const agents = useAgents();
  const runs = useRuns(repo?.id);
  const qc = useQueryClient();
  const certified = (tasks.data ?? []).filter((t) => t.status === "certified");
  const [taskId, setTaskId] = useState<number | "">(params.get("task") ? Number(params.get("task")) : "");
  const selectedTaskId = certified.some((t) => t.id === taskId) ? taskId : "";
  const [agentId, setAgentId] = useState<number | "">("");
  const [mode, setMode] = useState<"standard" | "graph_assisted">("standard");
  const [liveId, setLiveId] = useState<number | null>(null);
  const [cmp, setCmp] = useState<number[]>([]);
  const [filterStatus, setFilterStatus] = useState("");
  const agent = agents.data?.find((a) => a.id === agentId);
  useEffect(() => { if (agent?.provider === "fixture") setMode(agent.params.mode as "standard" | "graph_assisted"); }, [agent]);
  const start = useMutation({
    mutationFn: () => post<Run>("/evaluations", { task_id: selectedTaskId, agent_id: agentId, mode }),
    onSuccess: (r) => { setLiveId(r.id); qc.invalidateQueries({ queryKey: ["runs"] }); },
  });
  const rows = useMemo(() => (runs.data?.items ?? []).filter((r) => !filterStatus || (filterStatus === "passed" ? r.success : filterStatus === "failed" ? r.status === "done" && !r.success : r.status === filterStatus)), [runs.data, filterStatus]);
  const pair = cmp.map((id) => runs.data?.items.find((r) => r.id === id)).filter(Boolean) as Run[];
  const sel = "w-full rounded-xl border border-amber/30 bg-night px-3 py-2.5 font-cond text-[1rem] text-ivory outline-none focus:border-gold";

  if (!hydrated || !repo) return !hydrated || repoPending ? <TrailLoader label="Loading the workspace" /> : <Empty title="No repository yet">Load the demo or connect a repository first.</Empty>;
  return (
    <>
      <PageTitle vt="vt-evals-title" eyebrow="Evaluations" title="Run agents against certified tasks">
        Every run happens in a fresh workspace copy. Hidden tests, scored layer by layer, decide the result; regression tests use the baseline&apos;s own copies, so editing tests cannot help.
      </PageTitle>

      {/* launch console */}
      <Panel className="p-5">
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end">
          <Step n={1} label="Task" done={!!selectedTaskId}>
            <label className="sr-only" htmlFor="eval-task">Task</label>
            <select id="eval-task" className={sel} value={selectedTaskId} onChange={(e) => setTaskId(Number(e.target.value) || "")}>
              <option value="">Choose a certified task</option>
              {certified.map((t) => <option key={t.id} value={t.id}>{t.title} · {t.path_length} layers</option>)}
            </select>
          </Step>
          <Step n={2} label="Agent" done={!!agentId}>
            <label className="sr-only" htmlFor="eval-agent">Agent</label>
            <select id="eval-agent" className={sel} value={agentId} onChange={(e) => setAgentId(Number(e.target.value) || "")}>
              <option value="">Choose an agent</option>
              {agents.data?.map((a) => <option key={a.id} value={a.id} disabled={!a.available}>{a.available ? a.name : `${a.name.replace(/\s*\(not configured\)$/, "")} (not configured)`}</option>)}
            </select>
          </Step>
          <Step n={3} label="Mode" done={!!agentId}>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-amber/30 p-1" role="radiogroup" aria-label="Mode">
              {(["standard", "graph_assisted"] as const).map((m) => {
                const locked = agent?.provider === "fixture" && agent.params.mode !== m;
                return <button key={m} role="radio" aria-checked={mode === m} disabled={locked} onClick={() => setMode(m)} className={`rounded-lg px-3 py-1.5 font-cond text-[0.98rem] disabled:opacity-35 ${mode === m ? "nav-active" : "text-champagne"}`}>{m === "standard" ? "Standard" : "Graph-assisted"}</button>;
              })}
            </div>
          </Step>
          <div className="relative z-10 flex flex-col gap-1.5">
            <span className="flex items-center gap-2 font-cond text-sm text-champagne"><span className="grid h-6 w-6 place-items-center rounded-full border border-amber/40 text-xs font-bold text-amber">4</span>Launch</span>
            <Button className="!py-2.5 !px-6" disabled={!selectedTaskId || !agent?.available || !repo.can_execute || start.isPending} onClick={() => start.mutate()}><Play size={16} />{start.isPending ? "Starting…" : "Run evaluation"}</Button>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 font-cond text-sm text-faint">
          <span>Standard: instruction and tools only. Graph-assisted: plus the mapped data path, never the reference or hidden tests.</span>
          {agent && !agent.is_ai_model && <span className="text-champagne/80">Fixture agents demonstrate the pipeline and never count as AI-model evidence.</span>}
          {agents.data?.some((a) => !a.available) && <span>AI models appear once their key and model are set. <Link href="/settings" className="text-amber hover:underline">Settings</Link></span>}
        </div>
        {start.error && <div className="mt-3"><ErrorBox error={start.error} /></div>}
      </Panel>

      <div className="mt-5">
        {liveId ? <Live runId={liveId} /> : (
          <Panel className="p-5"><Empty title="Nothing running">Set the four steps above and launch a run. Progress, actions and layer results stream here as they happen.</Empty></Panel>
        )}
      </div>

      {pair.length === 2 && (
        <Panel className="mt-5 p-5">
          <div className="flex items-center justify-between"><span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">Side-by-side</span>
            <div className="flex gap-3"><Link href={`/replay?run=${pair[0].id}&compare=${pair[1].id}`} className="font-cond text-sm text-amber hover:underline">Compare replays</Link><button className="font-cond text-sm text-mute hover:text-gold" onClick={() => setCmp([])}>Clear</button></div></div>
          <div className="mt-3 grid gap-6 md:grid-cols-2">{pair.map((r) => <div key={r.id}><p className="mb-2 font-cond text-lg text-ivory">#{r.id} {r.agent.name} · {r.mode === "graph_assisted" ? "graph-assisted" : "standard"}</p><RunSummary run={r} /></div>)}</div>
        </Panel>
      )}

      <Panel className="mt-5 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">Run history</span><p className="text-sm text-faint">Tick two runs to compare them.</p></div>
          <div className="flex gap-1 rounded-full border border-amber/25 p-1 font-cond text-sm" role="group" aria-label="Filter runs">
            {[["", "All"], ["passed", "Passed"], ["failed", "Failed"], ["running", "Running"]].map(([v, l]) => <button key={v} aria-pressed={filterStatus === v} onClick={() => setFilterStatus(v)} className={`rounded-full px-3 py-1 ${filterStatus === v ? "nav-active" : "text-champagne"}`}>{l}</button>)}
          </div>
        </div>
        {runs.error && <ErrorBox error={runs.error} />}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="font-cond text-faint"><tr>{["", "Run", "Task", "Agent", "Mode", "Layers", "Result", "When"].map((h) => <th key={h} className="border-b border-amber/15 px-2 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={8} className="px-2 py-6 text-center text-mute">No runs yet.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} className="border-b border-amber/10 hover:bg-raised/40">
                  <td className="px-2 py-2"><input type="checkbox" aria-label={`Compare run ${r.id}`} className="accent-amber" checked={cmp.includes(r.id)} onChange={(e) => setCmp((c) => (e.target.checked ? [...c, r.id].slice(-2) : c.filter((x) => x !== r.id)))} /></td>
                  <td className="px-2 py-2"><button className="text-amber hover:underline" onClick={() => setLiveId(r.id)}>#{r.id}</button></td>
                  <td className="max-w-[260px] truncate px-2 py-2 text-ivory">{r.task_title}</td>
                  <td className="px-2 py-2">{r.agent.name}</td>
                  <td className="px-2 py-2">{r.mode === "graph_assisted" ? "graph-assisted" : "standard"}</td>
                  <td className="px-2 py-2"><span className="flex gap-0.5">{r.layers.map((l) => <span key={l.layer} title={`${LAYER_LABEL[l.layer] ?? l.layer}: ${l.passed ? "passed" : "failed"}`} className={`h-2.5 w-4 rounded-sm ${l.passed ? "bg-ok" : "bg-bad"}`} />)}</span></td>
                  <td className="px-2 py-2">{r.status === "done" ? (r.success ? <span className="flex items-center gap-1 text-ok"><CheckCircle2 size={14} />passed</span> : <span className="flex items-center gap-1 text-bad"><XCircle size={14} />failed</span>) : <StatusChip status={r.status} />}</td>
                  <td className="px-2 py-2 text-faint">{new Date(r.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

export default function EvaluationsPage() {
  return <Suspense fallback={<TrailLoader label="Loading" />}><EvaluationsInner /></Suspense>;
}
