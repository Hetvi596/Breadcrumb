"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ClipboardList, FlaskConical, Link2, Lock, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CodeLines } from "@/components/CodeLines";
import { Button, ButtonLink, Empty, ErrorBox, PageTitle, Panel, Skeleton, StatusChip, TrailLoader } from "@/components/ui/kit";
import { api, LAYER_LABEL, post, type Gate, type Task } from "@/lib/api";
import { useCurrentRepo, useHydrated, useTasks } from "@/lib/hooks";

const SCOPE_LABEL: Record<string, string> = { full: "Full propagation", persisted: "Persisted", stored_internal: "Stored internal", api_echo: "API echo" };

/** The seven gates drawn as a breadcrumb trail: lit checkpoints pass, red ones fail, dark ones have not run. */
function GateTrail({ gates, status, onPick, picked }: { gates: Gate[]; status: string; onPick: (g: Gate) => void; picked: number | null }) {
  const names = ["Baseline", "Not solved", "Reference", "Regression", "Mutants", "Anti-cheat", "Reproducible"];
  const firstFail = gates.findIndex((g) => !g.passed);
  const reached = firstFail === -1 ? gates.length : firstFail + 1;
  const W = 900, pts = names.map((_, i) => ({ x: 50 + i * ((W - 100) / 6), y: 62 + (i % 2 ? -16 : 16) }));
  const d = pts.map((p, i) => (i === 0 ? `M${p.x} ${p.y}` : `C${pts[i - 1].x + 55} ${pts[i - 1].y} ${p.x - 55} ${p.y} ${p.x} ${p.y}`)).join(" ");
  return (
    <svg viewBox={`0 0 ${W} 132`} className="w-full" role="img" aria-label={`Certification trail: ${gates.filter((g) => g.passed).length} of 7 gates passed`}>
      <defs><filter id="gtGlow"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
      <path d={d} fill="none" stroke="#3a2a18" strokeWidth="3" strokeDasharray="4 6" />
      {gates.length > 0 && (
        <motion.path key={gates.map((g) => g.passed).join()} d={d} fill="none" stroke={firstFail === -1 ? "#ffb52e" : "#ffb52e"} strokeWidth="3.5" strokeLinecap="round" filter="url(#gtGlow)"
          initial={{ pathLength: 0 }} animate={{ pathLength: Math.min(1, (reached - 1) / 6) }} transition={{ duration: 1.1, ease: "easeInOut" }} />
      )}
      {names.map((n, i) => {
        const g = gates[i];
        const col = !g ? (status === "certifying" ? "#ffb52e" : "#5a4a38") : g.passed ? "#ffb52e" : "#ef4444";
        return (
          <g key={n} onClick={() => g && onPick(g)} className={g ? "cursor-pointer" : ""} role={g ? "button" : undefined} tabIndex={g ? 0 : -1} aria-label={g ? `Gate ${i + 1}: ${g.gate}, ${g.passed ? "passed" : "failed"}` : `Gate ${i + 1} not run`}
            onKeyDown={(e) => { if (g && (e.key === "Enter" || e.key === " ")) onPick(g); }}>
            {picked === i + 1 && <circle cx={pts[i].x} cy={pts[i].y} r="22" fill="none" stroke="#fff4e5" strokeOpacity="0.6" />}
            <motion.circle cx={pts[i].x} cy={pts[i].y} r="15" fill="#0d0a07" stroke={col} strokeWidth="3" filter={g ? "url(#gtGlow)" : undefined}
              initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.15 * i }} style={{ transformOrigin: `${pts[i].x}px ${pts[i].y}px` }} />
            {g && (g.passed ? <path d={`M${pts[i].x - 6} ${pts[i].y} l4 4 l8 -9`} fill="none" stroke="#ffd36b" strokeWidth="2.6" /> : <path d={`M${pts[i].x - 5} ${pts[i].y - 5} l10 10 M${pts[i].x + 5} ${pts[i].y - 5} l-10 10`} stroke="#ef4444" strokeWidth="2.6" />)}
            {!g && status === "certifying" && <circle cx={pts[i].x} cy={pts[i].y} r="5" fill="#ffb52e"><animate attributeName="opacity" values="0.2;1;0.2" dur="1.2s" repeatCount="indefinite" /></circle>}
            <text x={pts[i].x} y={pts[i].y + (i % 2 ? -26 : 36)} textAnchor="middle" fontSize="13" fill={g ? "#fff4e5" : "#8c8073"} fontFamily="Barlow Semi Condensed, sans-serif">{i + 1}. {n}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function TaskLab() {
  const hydrated = useHydrated();
  const { repo, busy, pending: repoPending } = useCurrentRepo();
  const tasks = useTasks(repo?.id, busy);
  const [status, setStatus] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const list = useMemo(() => (tasks.data ?? []).filter((t) => !status || t.status === status), [tasks.data, status]);
  const groups = useMemo(() => {
    const m = new Map<number, Task[]>();
    list.forEach((t) => m.set(t.path_length, [...(m.get(t.path_length) ?? []), t]));
    return [...m.entries()].sort((a, b) => b[0] - a[0]);
  }, [list]);
  const current = list.some((t) => t.id === sel) ? sel : list[0]?.id ?? null;
  const detail = useQuery({ queryKey: ["task", current, tasks.dataUpdatedAt], queryFn: () => api<Task>(`/tasks/${current}`), enabled: !!current });
  const pairs = useQuery({ queryKey: ["pairs", repo?.id], queryFn: () => api<Array<{ id: number; short_task_id: number; long_task_id: number; criteria: Record<string, number[]> }>>(`/task-pairs?repo_id=${repo!.id}`), enabled: !!repo });
  const qc = useQueryClient();
  const recert = useMutation({ mutationFn: (id: number) => post<Task>(`/tasks/${id}/certify`), onSuccess: () => qc.invalidateQueries({ queryKey: ["tasks"] }) });
  const counts = (tasks.data ?? []).reduce<Record<string, number>>((a, t) => ({ ...a, [t.status]: (a[t.status] ?? 0) + 1 }), {});

  if (!hydrated || !repo) return !hydrated || repoPending ? <TrailLoader label="Loading the workspace" /> : <Empty title="No repository yet">Load the demo or connect a repository first.</Empty>;
  const t = detail.data;
  const myPairs = (pairs.data ?? []).filter((p) => p.short_task_id === current || p.long_task_id === current);
  const name = (id: number) => tasks.data?.find((x) => x.id === id)?.title ?? `Task ${id}`;
  return (
    <>
      <PageTitle vt="vt-tasklab-title" eyebrow="Task Lab" title="Verified coding tasks"
        right={
          <div className="flex gap-1 rounded-full border border-amber/25 p-1 font-cond text-sm" role="group" aria-label="Filter by status">
            {[["", `All ${tasks.data?.length ?? 0}`], ["certified", `Certified ${counts.certified ?? 0}`], ["rejected", `Rejected ${counts.rejected ?? 0}`], ["certifying", `Running ${counts.certifying ?? 0}`]].map(([v, l]) => (
              <button key={v} aria-pressed={status === v} onClick={() => setStatus(v)} className={`rounded-full px-3 py-1 ${status === v ? "nav-active" : "text-champagne hover:text-gold"}`}>{l}</button>
            ))}
          </div>}>
        Each task follows a real data path, ships with a reference patch and hidden layer tests, and is published only when all seven gates pass.
      </PageTitle>
      <p className="mb-4 text-sm text-mute"><Link href="/task-lab/manual" className="text-amber hover:underline">Create a custom Python task</Link> with a reference change and private layer tests. A ready container sandbox is required.</p>

      <div className="grid gap-5 lg:grid-cols-[330px_minmax(0,1fr)]">
        {/* task rail */}
        <Panel className="flex max-h-[calc(100vh-210px)] flex-col p-4">
          <p className="mb-3 flex items-center gap-2 font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber"><ClipboardList size={15} />Tasks by path length</p>
          {tasks.isLoading && <Skeleton className="h-60" />}
          {tasks.error && <ErrorBox error={tasks.error} />}
          {!tasks.isLoading && list.length === 0 && <p className="text-sm text-mute">{busy ? "Tasks are being generated and certified…" : "No tasks match this filter."}</p>}
          <div className="-mr-2 flex-1 overflow-auto pr-2">
            {groups.map(([len, ts]) => (
              <div key={len} className="mb-3">
                <p className="mb-1.5 flex items-center gap-2 font-cond text-[0.85rem] text-faint">
                  <span className="flex gap-0.5">{Array.from({ length: 5 }, (_, i) => <span key={i} className={`h-2 w-2 rounded-full ${i < len ? "bg-amber shadow-[0_0_5px_#ffb52e]" : "bg-line"}`} />)}</span>
                  {len} layers
                </p>
                <ul className="flex flex-col gap-1.5">
                  {ts.map((x) => (
                    <li key={x.id}>
                      <button onClick={() => { setSel(x.id); setGate(null); }} aria-current={current === x.id}
                        className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${current === x.id ? "border-gold bg-gradient-to-r from-amber/20 to-transparent shadow-[0_0_18px_-8px_#ffb52e]" : "border-amber/15 bg-night/60 hover:border-amber/50"}`}>
                        <span className="flex items-start justify-between gap-2"><span className="font-cond text-[0.98rem] leading-snug text-ivory">{x.title.replace(/ \(.+\)$/, "")}</span><StatusChip status={x.status} /></span>
                        <span className="mt-1 block font-cond text-xs text-faint">{SCOPE_LABEL[x.spec.scope ?? ""] ?? x.category} · {x.required_files.length} files · {x.patch_lines} lines{x.gates_total > 0 && ` · gates ${x.gates_passed}/${x.gates_total}`}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </Panel>

        {/* task sheet */}
        {!t ? (detail.isLoading ? <Skeleton className="h-96" /> : <Empty title="Select a task" />) : (
          <motion.div key={t.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex min-w-0 flex-col gap-5">
            <Panel className="p-6" vt="vt-tasklab">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="code-mono text-[12.5px] text-amber">{t.key} · baseline {t.baseline_commit.slice(0, 8)}</p>
                  <h2 className="mt-1 font-serif text-[2.1rem] font-bold leading-tight">{t.title}</h2>
                </div>
                <div className="flex gap-2">
                  <Button variant="ghost" disabled={recert.isPending || t.status === "certifying" || !t.reference_patch} onClick={() => recert.mutate(t.id)}><RefreshCw size={15} />Re-certify</Button>
                  {t.status === "certified" && <ButtonLink href={`/evaluations?task=${t.id}`}><FlaskConical size={16} />Evaluate an agent</ButtonLink>}
                </div>
              </div>
              <p className="mt-3 max-w-4xl text-[1.04rem] leading-relaxed text-ivory/90">{t.instruction}</p>
              {t.spec.note && <p className="mt-2 text-sm text-champagne">{t.spec.note}</p>}

              <div className="mt-5 rounded-2xl border border-amber/20 bg-night/60 px-4 pt-2">
                <div className="flex items-center justify-between"><span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">Certification trail</span><StatusChip status={t.status} /></div>
                <GateTrail gates={t.gates ?? []} status={t.status} picked={gate?.order ?? null} onPick={(g) => setGate(gate?.order === g.order ? null : g)} />
                <AnimatePresence>
                  {gate && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className={`mb-4 rounded-xl border p-3 text-sm ${gate.passed ? "border-ok/40 bg-ok/5" : "border-bad/50 bg-bad/5"}`}>
                        <p className="flex items-center gap-2 font-cond text-[1.02rem] text-ivory">{gate.passed ? <Check size={16} className="text-ok" /> : <X size={16} className="text-bad" />}Gate {gate.order}: {gate.gate}</p>
                        <p className="mt-1 text-mute">{gate.detail}</p>
                        {Object.keys(gate.evidence ?? {}).length > 0 && <pre className="code-mono mt-2 max-h-48 overflow-auto rounded-lg bg-[#120c07] p-2.5 text-[11.5px] text-faint">{JSON.stringify(gate.evidence, null, 2)}</pre>}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                {!gate && (t.gates?.length ?? 0) > 0 && <p className="pb-3 font-cond text-xs text-faint">Select a checkpoint to see that gate&apos;s evidence.</p>}
                {/* keep the gate names discoverable as text for assistive tech and tests */}
                <ul className="sr-only">{t.gates?.map((g) => <li key={g.order}>Gate {g.order}: {g.gate}</li>)}</ul>
              </div>
            </Panel>

            <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
              <Panel className="p-5">
                <div className="mb-3 flex items-center justify-between"><span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">Reference implementation</span><span className="font-cond text-xs text-faint">{t.patch_lines} changed lines</span></div>
                {t.reference_patch ? <CodeLines code={t.reference_patch} diff className="max-h-[440px]" /> : <p className="text-sm text-mute">No reference implementation exists for this candidate.</p>}
              </Panel>
              <div className="flex flex-col gap-5">
                <Panel className="p-5">
                  <span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">Required layers</span>
                  <ol className="mt-3 flex flex-col gap-2">
                    {t.required_layers.map((l, i) => (
                      <li key={l} className="flex items-start gap-3">
                        <span className="icon-orb h-7 w-7 shrink-0 font-cond text-sm font-bold">{i + 1}</span>
                        <span><span className="block font-cond text-[1rem] text-ivory">{LAYER_LABEL[l] ?? l}</span><span className="code-mono block text-[11.5px] text-faint">{t.layer_files?.[l]?.join(", ")}</span></span>
                      </li>
                    ))}
                  </ol>
                </Panel>
                <Panel className="p-5">
                  <span className="flex items-center gap-2 font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber"><Lock size={14} />Hidden tests · {t.hidden_tests?.length ?? 0}</span>
                  <p className="mt-1 text-xs text-faint">Contents stay protected and outside every agent workspace; values are re-randomised per run.</p>
                  <ul className="code-mono mt-2 max-h-40 overflow-auto text-[11.5px] text-champagne">{t.hidden_tests?.map((h) => <li key={h}>{h}</li>)}</ul>
                </Panel>
                <Panel className="p-5">
                  <span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">Matched pairs</span>
                  {myPairs.length === 0 ? <p className="mt-2 text-sm text-mute">No comparable task of similar size with a different path length.</p> : (
                    <ul className="mt-2 flex flex-col gap-2 text-sm">{myPairs.map((p) => {
                      const other = p.short_task_id === current ? p.long_task_id : p.short_task_id;
                      return (
                        <li key={p.id} className="rounded-xl border border-amber/20 bg-night/60 p-2.5">
                          <button onClick={() => setSel(other)} className="flex items-center gap-1.5 text-left text-amber hover:underline"><Link2 size={14} />{name(other)}</button>
                          <p className="mt-1 font-cond text-xs text-faint">files {p.criteria.file_count?.join(" vs ")} · patch {p.criteria.patch_lines?.join(" vs ")} · path {p.criteria.path_length?.join(" vs ")}</p>
                        </li>);
                    })}</ul>
                  )}
                  <Link href="/insights" className="mt-3 inline-block font-cond text-sm text-amber hover:underline">See pair results in Insights</Link>
                </Panel>
              </div>
            </div>
          </motion.div>
        )}
      </div>
    </>
  );
}
