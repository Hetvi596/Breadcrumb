"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Background, Controls, MarkerType, MiniMap, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AnimatePresence, motion } from "framer-motion";
import { Boxes, Code2, Database, FileText, Route, Scale, Search, Settings2, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { SourceViewer } from "@/components/SourceViewer";
import { Button, Empty, ErrorBox, PageTitle, StatusChip, TrailLoader } from "@/components/ui/kit";
import { api, LAYER_LABEL, post, type DataPath, type Repo } from "@/lib/api";
import { useCurrentRepo, useHydrated } from "@/lib/hooks";

interface GNode { id: string; label: string; file: string; layer: string; kind: string; language?: string; lines?: number; symbols?: number; line?: number }
interface GEdge { id: string; source: string; target: string; kind: string; data_flow: boolean; verification: string; confidence: number; count?: number; edge_ids: number[] }
interface EdgeDetail { id: number; source: string; target: string; kind: string; data_flow: boolean; confidence: number; provenance: string; verification: string; evidence: Array<Record<string, unknown>> }

const COLS = ["api", "validation", "business", "data_access", "models", "reporting", "other", "test"];
const LAYER_ICON: Record<string, React.ReactNode> = { api: <Code2 size={15} />, validation: <Scale size={15} />, business: <Settings2 size={15} />, data_access: <Database size={15} />, models: <Boxes size={15} />, reporting: <FileText size={15} /> };
const VERIF_COLOR: Record<string, string> = { runtime_verified: "#57b965", static_inferred: "#ffb52e", unverified: "#8c8073", conflicting: "#ef4444" };
const VERIF_LABEL: Record<string, string> = { runtime_verified: "Runtime verified", static_inferred: "Statically inferred", unverified: "Unverified", conflicting: "Conflicting evidence" };
const KINDS: Array<[string, string]> = [["", "All relationships"], ["call", "Calls"], ["import", "Imports"], ["field_flow", "Data flow"], ["writes", "Writes"], ["inherits", "Inherits"]];

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 font-cond text-[0.95rem] transition ${on ? "border-gold bg-gradient-to-b from-amber/30 to-amber-deep/10 text-ivory shadow-[0_0_16px_-4px_#ffb52e]" : "border-amber/25 bg-night/70 text-champagne/85 hover:border-amber/60"}`}>
      {children}
    </button>
  );
}

function CodeMapInner() {
  const params = useSearchParams();
  const hydrated = useHydrated();
  const { repo, pending: repoPending } = useCurrentRepo();
  const [level, setLevel] = useState<"file" | "symbol">("file");
  const [layer, setLayer] = useState(params.get("layer") ?? "");
  const [kind, setKind] = useState("");
  const [verification, setVerification] = useState("");
  const [q, setQ] = useState("");
  const [tests, setTests] = useState(false);
  const [file, setFile] = useState<string | null>(params.get("file"));
  const [line, setLine] = useState<number | undefined>();
  const [edge, setEdge] = useState<GEdge | null>(null);
  const [path, setPath] = useState<DataPath | null>(null);
  const qc = useQueryClient();
  const qs = new URLSearchParams({ level, ...(layer && { layer }), ...(kind && { kind }), ...(verification && { verification }), ...(q && { q }), include_tests: String(tests) });
  const graph = useQuery({ queryKey: ["graph", repo?.id, qs.toString(), repo?.analysis?.id], queryFn: () => api<{ nodes: GNode[]; edges: GEdge[] }>(`/repos/${repo!.id}/graph?${qs}`), enabled: !!repo });
  const paths = useQuery({ queryKey: ["paths", repo?.id, repo?.analysis?.id], queryFn: () => api<DataPath[]>(`/repos/${repo!.id}/paths`), enabled: !!repo });
  const symbols = useQuery({ queryKey: ["symbols", repo?.id, file], queryFn: () => api<Array<{ id: string; name: string; kind: string; line_start: number }>>(`/repos/${repo!.id}/symbols?path=${encodeURIComponent(file!)}`), enabled: !!repo && !!file });
  const evidence = useQuery({ queryKey: ["edge", edge?.id], queryFn: () => api<EdgeDetail[]>(`/edges?ids=${edge!.edge_ids.slice(0, 20).join(",")}`), enabled: !!edge });
  const regen = useMutation({ mutationFn: () => post<Repo>(`/tasks/generate`, { repo_id: repo!.id }), onSuccess: () => qc.invalidateQueries({ queryKey: ["repos"] }) });

  const ids = useMemo(() => path?.nodes.map((n) => (level === "file" ? n.split("::")[0] : n)) ?? [], [path, level]);
  const onPath = useMemo(() => new Set(ids), [ids]);
  const pathPairs = useMemo(() => new Set(ids.slice(1).map((b, i) => `${ids[i]}|${b}`)), [ids]);

  const { nodes, edges } = useMemo(() => {
    const data = graph.data;
    if (!data) return { nodes: [] as Node[], edges: [] as Edge[] };
    const byCol = new Map<string, GNode[]>();
    data.nodes.forEach((n) => byCol.set(n.layer, [...(byCol.get(n.layer) ?? []), n]));
    // invisible spacer so fitView leaves room for the floating Data paths card
    const nodes: Node[] = [{ id: "spacer", position: { x: -290, y: -70 }, data: { label: "" }, selectable: false, draggable: false, style: { width: 250, height: 10, opacity: 0, pointerEvents: "none" } }];
    COLS.filter((c) => byCol.has(c)).forEach((col, ci) => {
      nodes.push({ id: `col-${col}`, position: { x: ci * 230, y: -70 }, selectable: false, draggable: false, data: { label: (
        <div className="flex items-center justify-center gap-1.5 font-cond text-[15px] text-amber">{LAYER_ICON[col]}{LAYER_LABEL[col] ?? col}</div>) },
        style: { background: "transparent", border: "none", width: 200 } });
      byCol.get(col)!.sort((a, b) => a.id.localeCompare(b.id)).forEach((n, ri) => {
        const lit = onPath.has(n.id), sel = file === n.file && (level === "file" || line === n.line);
        nodes.push({
          id: n.id, position: { x: ci * 230, y: ri * (level === "file" ? 96 : 64) },
          data: { label: (
            <div className="text-left">
              <div className="code-mono truncate text-[12.5px] text-ivory">{n.label}</div>
              <div className="font-cond text-[11.5px] text-faint">{level === "file" ? `${n.lines} lines · ${n.symbols} symbols` : `${n.kind} · ${n.file.split("/").pop()}`}</div>
            </div>) },
          style: {
            width: 200, padding: 10, borderRadius: 14, color: "#fff4e5",
            background: lit ? "linear-gradient(180deg,#3d2711,#1d140b)" : "linear-gradient(180deg,#22170e,#17100a)",
            border: `1px solid ${sel ? "#fff4e5" : lit ? "#ffd36b" : "rgba(255,181,46,0.28)"}`,
            boxShadow: lit ? "0 0 26px -6px #ffb52e, inset 0 1px 0 rgba(255,228,170,.12)" : "inset 0 1px 0 rgba(255,228,170,.06)",
            opacity: path && !lit ? 0.45 : 1,
          },
        });
      });
    });
    const edges: Edge[] = data.edges.map((e) => {
      const hot = pathPairs.has(`${e.source}|${e.target}`);
      const color = hot ? "#ffd36b" : VERIF_COLOR[e.verification] ?? "#8c8073";
      return {
        id: e.id, source: e.source, target: e.target, animated: hot || e.data_flow,
        style: { stroke: color, strokeWidth: hot ? 3 : e.kind === "import" ? 0.8 : 1.5, opacity: path && !hot ? 0.18 : 0.9, strokeDasharray: e.verification === "static_inferred" && !hot ? "5 4" : undefined, filter: hot ? "drop-shadow(0 0 4px #ffb52e)" : undefined },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
      };
    });
    return { nodes, edges };
  }, [graph.data, onPath, pathPairs, path, file, level, line]);

  if (!hydrated || !repo) return !hydrated || repoPending ? <TrailLoader label="Loading the workspace" /> : <Empty title="No repository yet">Load the demo or connect a repository first. <Link className="text-amber" href="/repositories">Repositories</Link></Empty>;
  const stats = repo.stats;
  return (
    <>
      <PageTitle vt="vt-codemap-title" eyebrow="Code map" title="How data moves through the code"
        right={<div className="flex items-center gap-3 font-cond text-sm text-mute"><span>{stats?.files} files · {stats?.edges} relationships · {stats?.runtime.call_edges_verified}/{stats?.runtime.call_edges} calls seen at runtime</span><StatusChip status={repo.status} /></div>}>
        Files sit in their architectural layer. Green edges were observed while the tests ran; dashed amber ones come from static analysis only. Pick a data path to light it up.
      </PageTitle>

      <div className="widget mb-4 flex flex-wrap items-center gap-2 px-4 py-3">
        <label className="mr-2 flex min-w-[220px] items-center gap-2 rounded-full border border-amber/25 bg-night/80 px-3.5 py-1.5 focus-within:border-gold">
          <Search size={15} className="text-champagne" /><span className="sr-only">Search</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search files or functions" className="w-full bg-transparent font-cond text-[0.98rem] outline-none placeholder:text-faint" />
        </label>
        <Chip on={!layer} onClick={() => setLayer("")}>All layers</Chip>
        {COLS.slice(0, 6).map((c) => <Chip key={c} on={layer === c} onClick={() => setLayer(layer === c ? "" : c)}>{LAYER_ICON[c]}{LAYER_LABEL[c]}</Chip>)}
        <span className="mx-1 h-6 w-px bg-amber/20" />
        <label className="sr-only" htmlFor="cm-kind">Relationship</label>
        <select id="cm-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="rounded-full border border-amber/25 bg-night px-3 py-1.5 font-cond text-[0.95rem] text-champagne">{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <label className="sr-only" htmlFor="cm-ver">Verification</label>
        <select id="cm-ver" value={verification} onChange={(e) => setVerification(e.target.value)} className="rounded-full border border-amber/25 bg-night px-3 py-1.5 font-cond text-[0.95rem] text-champagne">
          <option value="">Any evidence</option>{Object.entries(VERIF_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex items-center gap-1.5 font-cond text-sm text-mute"><input type="checkbox" checked={tests} onChange={(e) => setTests(e.target.checked)} className="accent-amber" />Tests</label>
          <div className="grid grid-cols-2 rounded-full border border-amber/25 p-0.5 font-cond text-sm">
            {(["file", "symbol"] as const).map((l) => <button key={l} aria-pressed={level === l} onClick={() => setLevel(l)} className={`rounded-full px-3 py-1 ${level === l ? "nav-active" : "text-champagne"}`}>{l === "file" ? "Files" : "Functions"}</button>)}
          </div>
        </div>
      </div>

      <div className="widget relative h-[calc(100vh-290px)] min-h-[560px] overflow-hidden" style={{ viewTransitionName: "vt-codemap" }}>
        {graph.isLoading ? <div className="grid h-full place-items-center"><TrailLoader label="Mapping the graph" /></div> : graph.error ? <div className="p-4"><ErrorBox error={graph.error} /></div> : (
          <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: 0.12 }} minZoom={0.2} maxZoom={2} proOptions={{ hideAttribution: true }} colorMode="dark" style={{ background: "transparent" }}
            onNodeClick={(_, n) => { if (n.id.startsWith("col-") || n.id === "spacer") return; const g = graph.data!.nodes.find((x) => x.id === n.id); if (g) { setFile(g.file); setLine(g.line); setEdge(null); } }}
            onEdgeClick={(_, e) => setEdge(graph.data!.edges.find((x) => x.id === e.id) ?? null)}>
            <Background color="#3a2a18" gap={30} size={1.2} />
            <Controls showInteractive={false} position="bottom-left" />
            <MiniMap pannable zoomable position="bottom-right" nodeColor={(n) => (onPath.has(n.id) ? "#ffb52e" : "#49351f")} maskColor="rgba(13,10,7,0.72)" style={{ border: "1px solid rgba(255,181,46,.25)", borderRadius: 12 }} />
          </ReactFlow>
        )}

        <div className="absolute left-4 top-4 z-10 w-[270px] rounded-2xl border border-amber/30 bg-[#120c07]/90 p-3 backdrop-blur">
          <p className="mb-2 flex items-center gap-1.5 font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber"><Route size={15} />Data paths</p>
          {paths.data?.length === 0 && <p className="text-sm text-mute">No multi-layer data paths found.</p>}
          <div className="flex flex-col gap-2">
            {paths.data?.map((p) => (
              <button key={p.id} onClick={() => setPath(path?.id === p.id ? null : p)} aria-pressed={path?.id === p.id}
                className={`rounded-xl border px-3 py-2 text-left transition ${path?.id === p.id ? "border-gold bg-amber/15 shadow-[0_0_18px_-6px_#ffb52e]" : "border-amber/20 bg-night/70 hover:border-amber/60"}`}>
                <span className="block font-serif text-[1.1rem] font-bold text-ivory">{p.entity} lifecycle</span>
                <span className="mt-1 flex gap-1" aria-hidden="true">{p.layers.map((l, i) => <span key={i} className="h-1.5 flex-1 rounded-full bg-gradient-to-r from-amber-deep to-amber" />)}</span>
                <span className="mt-1 block font-cond text-xs text-faint">{p.layers.length} layers · {p.files.length} files · {p.support.replace("_", " ")}</span>
              </button>
            ))}
          </div>
          {path && (
            <div className="mt-2 flex flex-wrap gap-2 border-t border-amber/15 pt-2 text-sm">
              <Link href="/task-lab" className="font-cond text-amber hover:underline">View its tasks</Link>
              <Button variant="ghost" className="!px-3 !py-1 text-xs" disabled={regen.isPending || repo.status !== "ready"} onClick={() => regen.mutate()}><Sparkles size={13} />Regenerate tasks</Button>
            </div>
          )}
        </div>

        <div className="pointer-events-none absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 flex-wrap gap-4 rounded-full border border-amber/20 bg-[#120c07]/85 px-4 py-1.5 font-cond text-xs text-mute">
          {Object.entries(VERIF_LABEL).map(([k, v]) => <span key={k} className="flex items-center gap-1.5"><span className="h-0.5 w-5 rounded" style={{ background: VERIF_COLOR[k] }} />{v}</span>)}
        </div>

        <AnimatePresence>
          {(file || edge) && (
            <motion.aside initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ duration: 0.28 }}
              className="absolute bottom-4 right-4 top-4 z-20 flex w-[min(460px,92%)] flex-col gap-3 overflow-auto rounded-2xl border border-amber/35 bg-[#120c07]/95 p-4 shadow-[0_0_40px_-12px_#ffb52e] backdrop-blur">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-cond text-sm font-semibold uppercase tracking-[0.1em] text-amber">{edge ? "Why this connection exists" : "Inspector"}</p>
                  <p className="code-mono mt-1 break-all text-[13px] text-ivory">{edge ? `${edge.source} → ${edge.target}` : file}</p>
                </div>
                <button onClick={() => { setFile(null); setEdge(null); }} aria-label="Close inspector" className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-amber/30 text-champagne hover:text-gold"><X size={16} /></button>
              </div>
              {edge ? (
                <>
                  <p className="font-cond text-sm" style={{ color: VERIF_COLOR[edge.verification] }}>{edge.kind} · {VERIF_LABEL[edge.verification]} · confidence {edge.confidence}</p>
                  <ul className="flex flex-col gap-2">
                    {evidence.data?.map((d) => (
                      <li key={d.id} className="rounded-xl border border-amber/20 bg-night/80 p-2.5 text-[12.5px]">
                        <p className="code-mono text-champagne">{d.source.split("::")[1] ?? d.source} → {d.target.split("::")[1] ?? d.target}</p>
                        <p className="text-faint">{d.kind} · {d.provenance} · {VERIF_LABEL[d.verification]}</p>
                        {d.evidence.slice(0, 4).map((ev, i) => (
                          <p key={i} className="mt-0.5 text-ivory/90">{ev.runtime ? `Observed at runtime ${String(ev.count)}× in ${String(ev.test || "test run")}` : `${String(ev.file ?? "")}:${String(ev.line ?? "")} ${String(ev.note ?? (ev.field ? `uses field ${String(ev.field)} (${String(ev.how)})` : ""))}`}</p>
                        ))}
                      </li>
                    ))}
                  </ul>
                </>
              ) : file && (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {symbols.data?.filter((s) => s.kind !== "module").map((s) => (
                      <button key={s.id} onClick={() => setLine(s.line_start)} className="code-mono rounded-full border border-amber/25 px-2 py-0.5 text-[11.5px] text-champagne hover:border-gold">{s.name}</button>
                    ))}
                  </div>
                  <SourceViewer repoId={repo.id} path={file} line={line} height={440} />
                </>
              )}
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
    </>
  );
}

export default function CodeMapPage() {
  return <Suspense fallback={<TrailLoader label="Loading" />}><CodeMapInner /></Suspense>;
}
