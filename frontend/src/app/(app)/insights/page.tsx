"use client";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AlertTriangle, Download, FlaskConical, GitBranch, Info, Lightbulb, Network } from "lucide-react";
import { useState } from "react";
import { Button, Empty, ErrorBox, PageTitle, Panel, TrailLoader } from "@/components/ui/kit";
import { api, download, LAYER_LABEL } from "@/lib/api";
import { useCurrentRepo, useHydrated } from "@/lib/hooks";

interface Rate { n: number; successes: number; rate: number | null; ci95: [number, number] | null; mean_layer_score: number | null }
interface Insights {
  scope: { include_fixture: boolean; runs_in_scope: number; ai_model_runs: number; fixture_runs: number; note: string | null };
  success_by_path_length: Record<string, Rate>; success_by_category: Record<string, Rate>; by_agent: Record<string, Rate>; by_mode: Record<string, Rate>;
  layer_failure: Record<string, { failures: number; runs: number; rate: number }>; missed_files: Record<string, number>;
  matched_pairs: Array<{ pair_id: number; agent: string; mode: string; criteria: Record<string, number[]>; is_ai_model: boolean; short: Rate; long: Rate }>;
  hypothesis_status: string; certification: Record<string, number>; efficiency: { mean_tool_calls: number | null; mean_duration_s: number | null; estimated_cost_usd: number; runs_with_cost: number };
  hotspots: Array<{ file: string; missed_in_runs: number; share_of_misses: number; on_data_paths: number }>;
  runtime_coverage: { call_edges?: number; call_edges_verified?: number; executed?: boolean };
  readiness: { score: number; components: Record<string, number>; formula: string } | null;
  recommendations: Array<{ title: string; detail: string }>;
}

const Eyebrow = ({ children }: { children: React.ReactNode }) => <span className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">{children}</span>;

function Gauge({ score }: { score: number }) {
  const r = 70, c = 2 * Math.PI * r, arc = c * 0.75;
  return (
    <svg viewBox="0 0 180 160" className="w-[190px]" role="img" aria-label={`AI-readiness score ${score} of 100`}>
      <defs><linearGradient id="gauge" x1="0" x2="1"><stop offset="0" stopColor="#b97519" /><stop offset="1" stopColor="#ffd36b" /></linearGradient>
        <filter id="gGlow"><feGaussianBlur stdDeviation="3" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
      <circle cx="90" cy="90" r={r} fill="none" stroke="#2b1f13" strokeWidth="12" strokeDasharray={`${arc} ${c}`} transform="rotate(135 90 90)" strokeLinecap="round" />
      <motion.circle cx="90" cy="90" r={r} fill="none" stroke="url(#gauge)" strokeWidth="12" strokeLinecap="round" transform="rotate(135 90 90)" filter="url(#gGlow)"
        initial={{ strokeDasharray: `0 ${c}` }} animate={{ strokeDasharray: `${(arc * score) / 100} ${c}` }} transition={{ duration: 1.2, ease: "easeOut" }} />
      <text x="90" y="96" textAnchor="middle" fontSize="40" fontWeight="700" fill="#fff4e5" fontFamily="Cormorant Garamond, serif">{score}</text>
      <text x="90" y="120" textAnchor="middle" fontSize="12" fill="#8c8073" fontFamily="Barlow Semi Condensed, sans-serif">of 100</text>
    </svg>
  );
}

/** Columns with 95% Wilson-interval whiskers and sample sizes; empty buckets are shown as empty, not as zero. */
function RateColumns({ data, label }: { data: Record<string, Rate>; label: (k: string) => string }) {
  const rows = Object.entries(data);
  if (!rows.length) return <p className="py-10 text-center text-sm text-mute">No runs in scope.</p>;
  const H = 200, top = 22, base = H - 36, W = Math.max(560, rows.length * 140);
  const y = (v: number) => base - v * (base - top);
  const bw = 46;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[230px] w-full" role="img" aria-label="Success rate with 95% intervals">
      <defs><linearGradient id="col" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffd36b" /><stop offset="1" stopColor="#b97519" stopOpacity="0.85" /></linearGradient></defs>
      {[0, 0.5, 1].map((g) => <g key={g}><line x1="34" x2={W} y1={y(g)} y2={y(g)} stroke="#2b2015" /><text x="28" y={y(g) + 4} textAnchor="end" fontSize="11" fill="#8c8073">{g * 100}%</text></g>)}
      {rows.map(([k, v], i) => {
        const cx = 34 + (i + 0.5) * ((W - 34) / rows.length);
        const rate = v.rate ?? 0;
        return (
          <g key={k}>
            <motion.rect x={cx - bw / 2} width={bw} rx="6" fill="url(#col)" initial={{ y: base, height: 0 }} animate={{ y: y(rate), height: base - y(rate) }} transition={{ duration: 0.7, delay: i * 0.08 }} />
            {v.ci95 && <g stroke="#fff4e5" strokeOpacity="0.75"><line x1={cx} x2={cx} y1={y(v.ci95[0])} y2={y(v.ci95[1])} /><line x1={cx - 7} x2={cx + 7} y1={y(v.ci95[0])} y2={y(v.ci95[0])} /><line x1={cx - 7} x2={cx + 7} y1={y(v.ci95[1])} y2={y(v.ci95[1])} /></g>}
            <text x={cx} y={y(rate) - 8} textAnchor="middle" fontSize="13" fontWeight="600" fill="#fff4e5" fontFamily="Barlow Semi Condensed, sans-serif">{v.rate === null ? "–" : `${Math.round(rate * 100)}%`}</text>
            <text x={cx} y={base + 16} textAnchor="middle" fontSize="12.5" fill="#f5d394" fontFamily="Barlow Semi Condensed, sans-serif">{label(k)}</text>
            <text x={cx} y={base + 30} textAnchor="middle" fontSize="11" fill="#8c8073">n = {v.n}</text>
          </g>
        );
      })}
    </svg>
  );
}

export default function InsightsPage() {
  const hydrated = useHydrated();
  const { repo, pending: repoPending } = useCurrentRepo();
  const [fixture, setFixture] = useState(true);
  const q = useQuery({ queryKey: ["insights", repo?.id, fixture], queryFn: () => api<Insights>(`/insights?repo_id=${repo!.id}&include_fixture=${fixture}`), enabled: !!repo });
  if (!hydrated || !repo) return !hydrated || repoPending ? <TrailLoader label="Loading the workspace" /> : <Empty title="No repository yet">Load the demo first.</Empty>;
  const d = q.data;
  const exp = (fmt: string) => download(`/insights/export?format=${fmt}&repo_id=${repo.id}&include_fixture=${fixture}`, `breadcrumb-${repo.name}.${fmt}`);
  return (
    <>
      <PageTitle vt="vt-insights-title" eyebrow="Insights" title="What the evidence says"
        right={<div className="flex flex-wrap gap-2">{(["json", "csv", "md"] as const).map((f) => <Button key={f} variant="ghost" onClick={() => exp(f)}><Download size={15} />{f === "md" ? "Report" : f.toUpperCase()}</Button>)}</div>}>
        Every figure is computed from stored evaluation runs, with sample sizes and 95% intervals. No conclusion is drawn without enough AI-model runs.
      </PageTitle>
      {q.isLoading && <TrailLoader label="Aggregating results" />}
      {q.error && <ErrorBox error={q.error} />}
      {d && (
        <div className="flex flex-col gap-5">
          {/* report header: readiness gauge, key figures, scope */}
          <Panel className="grid items-center gap-6 p-6 lg:grid-cols-[auto_minmax(0,1fr)]" vt="vt-insights">
            <div className="flex flex-col items-center">
              {d.readiness ? <Gauge score={Math.round(d.readiness.score)} /> : <p className="text-sm text-mute">Readiness needs a completed analysis.</p>}
              <Eyebrow>AI-readiness</Eyebrow>
            </div>
            <div className="min-w-0">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {[["Runs in scope", d.scope.runs_in_scope], ["AI-model runs", d.scope.ai_model_runs], ["Certified tasks", d.certification.certified ?? 0], ["Mean tool calls", d.efficiency.mean_tool_calls ?? "–"]].map(([k, v]) => (
                  <div key={String(k)} className="rounded-2xl border border-amber/20 bg-night/60 px-4 py-3">
                    <p className="font-cond text-sm text-faint">{k}</p><p className="font-serif text-[2.2rem] font-bold leading-none text-ivory">{String(v)}</p>
                  </div>
                ))}
              </div>
              {d.readiness && <p className="mt-3 text-xs text-faint">{d.readiness.formula} Components: {Object.entries(d.readiness.components).map(([k, v]) => `${k.replaceAll("_", " ")} ${Math.round(v * 100)}%`).join(", ")}.</p>}
              <p className="mt-2 text-xs text-faint">Estimated model cost: ${d.efficiency.estimated_cost_usd.toFixed(4)} across {d.efficiency.runs_with_cost} priced runs. Unpriced runs are excluded.</p>
              <label className="mt-3 flex w-fit items-center gap-2 rounded-full border border-amber/25 px-4 py-1.5 text-sm text-mute">
                <input type="checkbox" className="accent-amber" checked={fixture} onChange={(e) => setFixture(e.target.checked)} /> Include fixture-agent runs (pipeline demonstration)
              </label>
              {d.scope.note && <p className="mt-3 flex items-start gap-2 rounded-xl border border-champagne/30 bg-champagne/5 px-3 py-2 text-sm text-champagne"><Info size={16} className="mt-0.5 shrink-0" />{d.scope.note}</p>}
            </div>
          </Panel>

          {d.scope.runs_in_scope === 0 ? <Empty title="No evaluation runs in scope yet">Run evaluations to populate this report.</Empty> : (
            <>
              <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
                <Panel className="p-5">
                  <Eyebrow>Does path length matter?</Eyebrow>
                  <p className="mt-1 text-sm text-mute">{d.hypothesis_status}</p>
                  <RateColumns data={d.success_by_path_length} label={(k) => `${k} layers`} />
                </Panel>
                <Panel className="p-5">
                  <Eyebrow>Standard vs graph-assisted</Eyebrow>
                  <div className="mt-4 flex flex-col gap-4">
                    {Object.entries(d.by_mode).map(([k, v]) => (
                      <div key={k}>
                        <div className="flex justify-between font-cond"><span className="flex items-center gap-2 text-ivory">{k === "graph_assisted" ? <Network size={16} className="text-amber" /> : <GitBranch size={16} className="text-champagne" />}{k === "graph_assisted" ? "Graph-assisted" : "Standard"}</span><span className="text-champagne">{v.successes}/{v.n} · {v.rate === null ? "–" : `${Math.round(v.rate * 100)}%`}</span></div>
                        <div className="mt-1.5 h-3 overflow-hidden rounded-full bg-[#2b1f13]"><motion.div className="h-full rounded-full bg-gradient-to-r from-amber-deep to-gold shadow-[0_0_10px_#ffb52e]" initial={{ width: 0 }} animate={{ width: `${(v.rate ?? 0) * 100}%` }} transition={{ duration: 0.8 }} /></div>
                        {v.ci95 && <p className="mt-1 font-cond text-xs text-faint">95% interval {Math.round(v.ci95[0] * 100)}–{Math.round(v.ci95[1] * 100)}% · mean layer score {v.mean_layer_score}%</p>}
                      </div>
                    ))}
                  </div>
                  <div className="mt-5 border-t border-amber/15 pt-4">
                    <Eyebrow>By agent</Eyebrow>
                    <ul className="mt-2 flex flex-col gap-1.5 text-sm">{Object.entries(d.by_agent).map(([k, v]) => <li key={k} className="flex justify-between"><span className="text-ivory">{k}</span><span className="font-cond text-champagne">{v.successes}/{v.n}</span></li>)}</ul>
                  </div>
                </Panel>
              </div>

              <div className="grid gap-5 xl:grid-cols-3">
                <Panel className="p-5">
                  <Eyebrow>Where layers fail</Eyebrow>
                  <ul className="mt-3 flex flex-col gap-3">{Object.entries(d.layer_failure).sort((a, b) => b[1].rate - a[1].rate).map(([l, v], i) => (
                    <li key={l}>
                      <div className="flex justify-between font-cond text-[0.98rem]"><span className="text-ivory">{LAYER_LABEL[l] ?? l}</span><span className="text-faint">{v.failures}/{v.runs} failed</span></div>
                      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-[#2b1f13]"><motion.div className="h-full rounded-full" style={{ background: `linear-gradient(90deg, #b97519, ${v.rate > 0.5 ? "#ef4444" : "#ffb52e"})` }} initial={{ width: 0 }} animate={{ width: `${v.rate * 100}%` }} transition={{ duration: 0.7, delay: i * 0.06 }} /></div>
                    </li>))}</ul>
                </Panel>
                <Panel className="p-5">
                  <Eyebrow>Architectural hotspots</Eyebrow>
                  {d.hotspots.length === 0 ? <p className="mt-2 text-sm text-mute">No required file has been missed yet.</p> : (
                    <ol className="mt-3 flex flex-col gap-2">{d.hotspots.map((h, i) => (
                      <li key={h.file} className="flex items-center gap-3 rounded-xl border border-amber/15 bg-night/60 px-3 py-2">
                        <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full border font-cond text-sm ${i === 0 ? "border-bad text-bad" : "border-amber/40 text-amber"}`}>{i + 1}</span>
                        <span className="code-mono min-w-0 flex-1 truncate text-[12.5px] text-ivory">{h.file}</span>
                        <span className="font-cond text-sm text-faint">missed {h.missed_in_runs}×</span>
                      </li>))}</ol>
                  )}
                </Panel>
                <Panel className="p-5">
                  <Eyebrow>By task category</Eyebrow>
                  <RateColumns data={d.success_by_category} label={(k) => k.replace("_", " ")} />
                </Panel>
              </div>

              <Panel className="p-5">
                <Eyebrow>Matched pairs: similar size, different path length</Eyebrow>
                {d.matched_pairs.length === 0 ? <p className="mt-2 text-sm text-mute">No matched pair has runs on both of its tasks with the same agent and mode yet.</p> : (
                  <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="font-cond text-faint"><tr>{["Agent", "Mode", "Files", "Patch lines", "Path length", "Short path", "Long path"].map((h) => <th key={h} className="border-b border-amber/15 px-2 py-2 font-medium">{h}</th>)}</tr></thead>
                    <tbody>{d.matched_pairs.map((p, i) => (
                      <tr key={i} className="border-b border-amber/10"><td className="px-2 py-2">{p.agent}{!p.is_ai_model && <span className="ml-1 text-xs text-champagne">(fixture)</span>}</td><td className="px-2 py-2">{p.mode.replace("_", "-")}</td>
                        <td className="px-2 py-2">{p.criteria.file_count?.join(" vs ")}</td><td className="px-2 py-2">{p.criteria.patch_lines?.join(" vs ")}</td><td className="px-2 py-2">{p.criteria.path_length?.join(" vs ")}</td>
                        <td className="px-2 py-2 text-ok">{p.short.successes}/{p.short.n}</td><td className="px-2 py-2 text-bad">{p.long.successes}/{p.long.n}</td></tr>))}</tbody>
                  </table></div>
                )}
              </Panel>
            </>
          )}

          <div className="grid gap-5 md:grid-cols-3">
            {d.recommendations.length === 0 ? <Panel className="p-5 md:col-span-3"><Eyebrow>Recommendations</Eyebrow><p className="mt-2 text-sm text-mute">No recommendations yet.</p></Panel> :
              d.recommendations.map((r, i) => (
                <motion.div key={r.title} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 * i }}>
                  <Panel className="h-full p-5">
                    <div className="flex items-start gap-3">
                      <span className="icon-orb h-11 w-11 shrink-0">{[<AlertTriangle key="a" size={20} />, <FlaskConical key="b" size={20} />, <Lightbulb key="c" size={20} />][i % 3]}</span>
                      <div><p className="font-serif text-[1.35rem] font-bold leading-tight text-ivory">{r.title}</p><p className="mt-1 text-sm text-mute">{r.detail}</p></div>
                    </div>
                  </Panel>
                </motion.div>
              ))}
          </div>
        </div>
      )}
    </>
  );
}
