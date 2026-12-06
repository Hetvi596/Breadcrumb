"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle, ArrowLeft, ArrowRight, Bot, Boxes, CheckCircle2, ChevronRight, Circle, ClipboardList, Code2, Database, FileText, Folder, FolderOpen,
  Layers, Network, Play, Scale, Settings2, Sparkles, XCircle,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { NewProjectButton } from "@/components/NewProject";
import { RepoPicker } from "@/components/RepoPicker";
import { TransitionLink, useTransitionNavigate } from "@/components/TransitionLink";
import type { Checkpoint } from "@/components/globe/CodebaseUniverse";
import { Button, ButtonLink, DemoBadge, Empty, ErrorBox, Panel, PanelHeader, Skeleton, TrailLoader } from "@/components/ui/kit";
import { api, LAYER_LABEL, post, type Overview, type Repo } from "@/lib/api";
import { useCurrentRepo, useOverview, useRun, useRuns } from "@/lib/hooks";

const CodebaseUniverse = dynamic(() => import("@/components/globe/CodebaseUniverse"), { ssr: false, loading: () => <div className="grid h-full place-items-center"><TrailLoader label="Loading the codebase universe" /></div> });

const CAPSULES: Record<string, { icon: React.ReactNode; title: string; sub: string; left: number; top: number; side: "l" | "r" }> = {
  api: { icon: <Code2 size={30} strokeWidth={1.8} />, title: "Routes", sub: "API layer", left: 21.4, top: 165, side: "l" },
  business: { icon: <Settings2 size={30} strokeWidth={1.8} />, title: "Services", sub: "Business logic", left: 24.2, top: 295, side: "l" },
  data_access: { icon: <Database size={30} strokeWidth={1.8} />, title: "Repositories", sub: "Data access", left: 66.6, top: 129, side: "r" },
  models: { icon: <Boxes size={30} strokeWidth={1.8} />, title: "Models", sub: "Data structures", left: 66.6, top: 225, side: "r" },
  reporting: { icon: <FileText size={30} strokeWidth={1.8} />, title: "Reports", sub: "Output & export", left: 65.6, top: 323, side: "r" },
};
const CAP_W = 192, CAP_H = 62;
const STAGE_H = 540, GLOBE_CY = 228, GLOBE_R = 222;

function checkpointsFrom(ov: Overview): Checkpoint[] {
  const path = ov.path;
  if (!path) return [];
  const run = ov.latest_run;
  const edited = new Set((run?.metrics?.files_edited as string[]) ?? []);
  const read = new Set((run?.metrics?.files_read as string[]) ?? []);
  const missed = new Set((run?.metrics?.required_files_missed as string[]) ?? []);
  const required = new Set(run?.required_files ?? []);
  const seen = new Set<string>();
  return path.nodes.flatMap((node, i) => {
    const file = node.split("::")[0];
    if (seen.has(file)) return [];
    seen.add(file);
    let status: Checkpoint["status"] = "active";
    let detail = "On the mapped data path";
    if (run) {
      if (required.has(file) && missed.has(file)) { status = read.has(file) ? "partial" : "miss"; detail = read.has(file) ? "Read, never edited" : "Required, never opened"; }
      else if (edited.has(file)) { status = "ok"; detail = "Edited by the agent"; }
      else if (read.has(file)) { status = "active"; detail = "Read by the agent"; }
      else { status = "idle"; detail = "Not visited in the latest run"; }
    }
    return [{ id: `${i}-${file}`, file, label: node.split("::")[1] ?? file, layer: path.layers[i] ?? "", status, detail }];
  });
}

/** Curved connectors from each capsule into the globe, with lit endpoints and a hover pulse. */
function Connectors({ width, layers, hover, intro }: { width: number; layers: string[]; hover: string | null; intro: boolean }) {
  const cx = width / 2;
  return (
    <svg className="pointer-events-none absolute inset-0 hidden xl:block" width={width} height={STAGE_H} aria-hidden="true">
      <defs><filter id="cglow"><feGaussianBlur stdDeviation="2.2" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter></defs>
      {layers.map((layer, i) => {
        const c = CAPSULES[layer];
        if (!c) return null;
        const x0 = c.side === "l" ? (c.left / 100) * width + CAP_W : (c.left / 100) * width;
        const y0 = c.top + CAP_H / 2;
        const ang = Math.atan2(y0 - GLOBE_CY, x0 - cx);
        const x1 = cx + Math.cos(ang) * (GLOBE_R - 6), y1 = GLOBE_CY + Math.sin(ang) * (GLOBE_R - 6);
        const mx = (x0 + x1) / 2;
        const d = `M${x0} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${x1} ${y1}`;
        const on = hover === layer, dim = hover && !on;
        return (
          <g key={layer} opacity={dim ? 0.3 : 1} style={{ transition: "opacity 220ms" }}>
            <motion.path d={d} fill="none" stroke="#ffb52e" strokeWidth={on ? 2.6 : 1.6} filter="url(#cglow)" strokeLinecap="round"
              initial={intro ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ delay: intro ? 3.0 + i * 0.1 : 0, duration: 0.6, ease: "easeOut" }} />
            <circle cx={x0} cy={y0} r={4.5} fill="#ffd36b" filter="url(#cglow)" />
            <circle cx={x1} cy={y1} r={on ? 6 : 4.5} fill="#ffb52e" filter="url(#cglow)" />
            {on && (
              <circle r={4} fill="#fff4e5" filter="url(#cglow)">
                <animateMotion dur="0.9s" repeatCount="indefinite" path={d} />
              </circle>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function FileTree({ files, loading }: { files: Array<{ path: string; layer: string }>; loading: boolean }) {
  const dirs = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const f of files) {
      if (f.layer === "test") continue;
      const parts = f.path.split("/");
      const dir = parts.length > 1 ? parts.slice(0, -1).join("/") : ".";
      m.set(dir, [...(m.get(dir) ?? []), parts[parts.length - 1]]);
    }
    return [...m.entries()];
  }, [files]);
  const [open, setOpen] = useState<string | null>(null);
  const opened = useRef(false);
  useEffect(() => { if (!opened.current && dirs.length) { opened.current = true; setOpen(dirs[0][0]); } }, [dirs]);
  if (loading) return <Skeleton className="h-36" />;
  return (
    <div className="max-h-[150px] overflow-auto pr-1 font-cond text-[1rem]" aria-label="Repository files">
      {dirs.map(([dir, names]) => {
        const isOpen = open === dir;
        return (
          <div key={dir}>
            <button onClick={() => setOpen(isOpen ? null : dir)} aria-expanded={isOpen} className="flex w-full items-center gap-2 py-0.5 text-ivory hover:text-gold">
              {isOpen ? <FolderOpen size={16} className="text-champagne" /> : <Folder size={16} className="text-champagne" />}{dir === "." ? "root" : dir}/
            </button>
            <AnimatePresence initial={false}>
              {isOpen && (
                <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }} className="ml-3 overflow-hidden border-l border-line pl-3">
                  {names.map((n) => <li key={n}><Link href={`/code-map?file=${encodeURIComponent(dir === "." ? n : `${dir}/${n}`)}`} className="flex items-center gap-2 py-0.5 text-mute hover:text-gold"><FileText size={14} />{n}</Link></li>)}
                </motion.ul>
              )}
            </AnimatePresence>
            {!isOpen && names.slice(0, 0)}
          </div>
        );
      })}
    </div>
  );
}

/** Design width of the desktop composition (the main column at 1600 px). */
const DESIGN_W = 1552;
/** Space the page needs outside the composition: nav bar, main top and bottom padding. */
const CHROME_H = 59 + 20 + 28 + 2;

/**
 * Desktop: lay the whole Command Center out at one design size and scale it to fit the window,
 * so it always fits on one screen with no scrolling. Below 1280 px it falls back to normal flow.
 */
function FitToViewport({ children }: { children: React.ReactNode }) {
  const inner = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ on: boolean; s: number; h: number }>({ on: false, s: 1, h: 0 });
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => {
      const on = window.innerWidth >= 1280;
      if (!on) { setFit((f) => (f.on ? { on: false, s: 1, h: 0 } : f)); return; }
      const h = el.offsetHeight;
      const s = Math.min((window.innerWidth - 32) / DESIGN_W, (window.innerHeight - CHROME_H) / h, 1.6);
      setFit((f) => (f.on && Math.abs(f.s - s) < 0.001 && f.h === h ? f : { on: true, s, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => { ro.disconnect(); window.removeEventListener("resize", measure); };
  }, []);
  // One stable DOM structure, so the observer keeps watching the same element when fitting switches on or off.
  return (
    <div className={fit.on ? "relative left-1/2 -translate-x-1/2" : undefined} style={fit.on ? { width: DESIGN_W * fit.s, height: fit.h * fit.s } : undefined}>
      <div ref={inner} className={fit.on ? "origin-top-left" : undefined} style={fit.on ? { width: DESIGN_W, transform: `scale(${fit.s})` } : undefined}>{children}</div>
    </div>
  );
}

export default function CommandCenter() {
  const { repo, repos, busy } = useCurrentRepo();
  const ov = useOverview(repo?.id, busy);
  const qc = useQueryClient();
  const go = useTransitionNavigate();
  const [intro, setIntro] = useState(false);
  useEffect(() => { if (!sessionStorage.getItem("bc-intro")) { setIntro(true); sessionStorage.setItem("bc-intro", "1"); } }, []);
  const layer: string | null = null; // capsules open the Code Map layer directly
  const [hover, setHover] = useState<string | null>(null);
  const [selected, setSelected] = useState<Checkpoint | null>(null);
  const [playKey, setPlayKey] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1500);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, [repo?.id]);
  const loadDemo = useMutation({ mutationFn: () => post<Repo>("/demo/load"), onSuccess: () => qc.invalidateQueries({ queryKey: ["repos"] }) });
  const tree = useQuery({ queryKey: ["tree", repo?.id, repo?.analysis?.id], queryFn: () => api<{ files: Array<{ path: string; layer: string }> }>(`/repos/${repo!.id}/tree`), enabled: !!repo });
  // The globe and Agent Replay show the newest run that failed, so the red marker is always a real miss. If none failed, they show the latest run.
  const runs = useRuns(repo?.id);
  const failed = useRun(runs.data?.items.find((r) => r.status === "done" && r.success === false)?.id);
  const o = useMemo(() => (ov.data && failed.data ? { ...ov.data, latest_run: failed.data } : ov.data), [ov.data, failed.data]);
  const checkpoints = useMemo(() => (o ? checkpointsFrom(o) : []), [o]);
  const d = (base: number) => (intro ? base : 0);

  if (repos.isLoading) return <div className="grid h-[70vh] place-items-center"><TrailLoader label="Connecting to the workspace" /></div>;
  if (repos.error) return <ErrorBox error={repos.error} />;
  if (!repo) {
    return (
      <div className="mx-auto mt-16 max-w-2xl">
        <Empty title="Your workspace is empty" action={
          <div className="flex flex-wrap justify-center gap-3">
            <TransitionLink href="/" className="btn-ghost inline-flex items-center gap-2 rounded-full px-4 py-2 font-cond text-sm font-semibold"><ArrowLeft size={16} />Landing page</TransitionLink>
            <Button onClick={() => loadDemo.mutate()} disabled={loadDemo.isPending}>{loadDemo.isPending ? "Loading…" : "Load demo workspace"}</Button>
            <NewProjectButton />
          </div>}>
          Load the bundled shop-api demo to see the full pipeline on a real layered backend, or connect your own repository.
        </Empty>
        {loadDemo.error && <div className="mt-4"><ErrorBox error={loadDemo.error} /></div>}
      </div>
    );
  }

  const stats = repo.stats;
  const capsuleLayers = (o?.capsules ?? []).map((c) => c.layer).filter((l) => CAPSULES[l]);
  const highlight = hover ?? layer;
  const openLayer = (l: string) => go(`/code-map?layer=${l}`);

  return (
    <>
      {intro && <button onClick={() => setIntro(false)} className="fixed bottom-5 right-5 z-50 rounded-full border border-line bg-obsidian/80 px-4 py-1.5 font-cond text-sm text-mute hover:text-gold">Skip intro</button>}
      <FitToViewport>
      {/* ---------------- stage: matches the reference composition at desktop sizes ---------------- */}
      <div ref={stage} className="relative flex flex-col gap-5 xl:block xl:h-[540px]">
        <motion.div className="xl:absolute xl:left-[2.4%] xl:top-[10px] xl:w-[38%]" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: d(0.4), duration: 0.5 }}>
          <span className="font-cond text-[0.98rem] font-semibold uppercase tracking-[0.06em] text-amber">Workspace</span>
          <h1 className="font-serif text-[2.9rem] font-bold italic leading-[1.02] text-ivory">Repository Overview</h1>
          <p className="mt-2 max-w-[29rem] font-cond text-[1.22rem] leading-snug text-ivory/90">Map your codebase, generate tasks, evaluate agents, and trace their behaviour, all in one place.</p>
        </motion.div>
        <motion.div className="relative z-20 xl:absolute xl:right-[2%] xl:top-[34px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: d(0.6) }}><div className="flex flex-wrap items-center gap-3"><TransitionLink href="/" className="btn-ghost inline-flex items-center gap-2 rounded-full px-4 py-2 font-cond text-sm font-semibold"><ArrowLeft size={16} />Landing page</TransitionLink><NewProjectButton /><RepoPicker /></div></motion.div>

        {/* globe */}
        <div className="relative mx-auto h-[400px] w-full max-w-[720px] md:h-[520px] xl:absolute xl:left-1/2 xl:-top-[40px] xl:h-[596px] xl:w-[720px] xl:-translate-x-1/2">
          {o ? (
            <CodebaseUniverse checkpoints={checkpoints} snippets={o.snippets} highlightLayer={highlight} onSelect={(c) => setSelected(c)} selectedId={selected?.id} playKey={playKey} skipIntro={!intro} />
          ) : ov.error ? <ErrorBox error={ov.error} /> : <div className="grid h-full place-items-center"><TrailLoader label={busy ? `Analysing: ${repo.analysis?.stage ?? ""}` : "Loading"} /></div>}
          <p className="pointer-events-none absolute bottom-0 left-1/2 -translate-x-1/2 whitespace-nowrap font-cond xl:bottom-[18px] text-[1.3rem] font-semibold tracking-[0.3em] text-amber [text-shadow:0_0_14px_rgb(255_181_46/0.6)]">CODEBASE UNIVERSE</p>
        </div>

        <Connectors width={width} layers={capsuleLayers} hover={hover} intro={intro} />
        {/* capsules (desktop: around the globe; smaller screens: a row) */}
        <div className="flex flex-wrap justify-center gap-3 xl:contents">
          {capsuleLayers.map((l, i) => {
            const c = CAPSULES[l];
            const files = o?.capsules.find((x) => x.layer === l)?.files ?? [];
            return (
              <motion.button key={l} data-active={highlight === l} aria-label={`${c.title}: ${c.sub}, ${files.length} files. Open in Code Map`}
                onMouseEnter={() => setHover(l)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(l)} onBlur={() => setHover(null)}
                onClick={() => openLayer(l)}
                initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: hover && hover !== l ? 0.55 : 1, scale: 1 }} transition={{ delay: d(3.2 + i * 0.1), duration: 0.35 }}
                className="capsule-ref group relative flex items-center gap-3 px-4 text-left xl:absolute"
                style={{ left: width >= 1200 ? `${c.left}%` : undefined, top: width >= 1200 ? c.top : undefined, width: CAP_W, height: CAP_H }}>
                <span className="text-amber drop-shadow-[0_0_8px_#ffb52e]">{c.icon}</span>
                <span className="min-w-0"><span className="block font-cond text-[1.2rem] font-semibold leading-tight text-ivory">{c.title}</span><span className="block font-cond text-[0.86rem] text-mute">{c.sub}</span></span>
                {hover === l && (
                  <span className="widget absolute left-1/2 top-full z-30 mt-2 w-56 -translate-x-1/2 px-3 py-2 text-left">
                    <span className="block font-cond text-[0.8rem] text-amber">{files.length} file{files.length === 1 ? "" : "s"} · click to inspect</span>
                    {files.slice(0, 4).map((f) => <span key={f} className="code-mono block truncate text-[11.5px] text-champagne">{f}</span>)}
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>

        {/* code map widget */}
        <motion.div className="xl:absolute xl:left-0 xl:top-[272px] xl:w-[22.2%]" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: d(3.5), duration: 0.45 }}>
          <Panel vt="vt-codemap" className="p-5 xl:h-[252px]">
            <PanelHeader icon={<Layers size={24} />} title="Code Map" subtitle="Explore structure, dependencies and data flow." href="/code-map" vtTitle="vt-codemap-title" />
            <div className="mt-3 grid grid-cols-[1fr_auto] gap-3">
              <FileTree files={tree.data?.files ?? []} loading={tree.isLoading} />
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-2.5 rounded-xl border border-amber/25 bg-raised/60 px-3 py-2.5">
                  <Network size={24} className="text-champagne" />
                  <div><p className="font-cond text-[1.2rem] font-semibold leading-none text-ivory">{stats?.layers.length ?? "–"} {stats?.layers.length === 1 ? "Layer" : "Layers"}</p>
                    <p className="mt-1 font-cond text-[0.8rem] text-mute">{stats ? `${stats.modules} Modules · ${stats.files} Files` : "analysing"}</p></div>
                </div>
                <TransitionLink href="/code-map" className="btn-amber inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 font-cond text-[1.02rem] font-semibold">Open Code Map <ArrowRight size={16} /></TransitionLink>
              </div>
            </div>
          </Panel>
        </motion.div>

        {/* evaluations widget */}
        <motion.div className="xl:absolute xl:right-0 xl:top-[272px] xl:w-[20.6%]" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: d(3.6), duration: 0.45 }}>
          <Panel vt="vt-evals" className="flex flex-col px-5 py-4 xl:h-[252px]">
            <PanelHeader icon={<Scale size={24} />} title="Evaluations" subtitle="Compare agent outputs with ground truth." href="/evaluations" vtTitle="vt-evals-title" />
            <div className="mt-2.5 flex flex-1 flex-col gap-2 overflow-hidden">
              {ov.isLoading && <Skeleton className="h-16" />}
              {o && o.agents.length === 0 && <p className="text-sm text-mute">No evaluation runs yet.</p>}
              {o?.agents.slice(0, 2).map((a) => {
                const cells = 5;
                const filled = a.layers_total ? Math.round((a.layers_passed / a.layers_total) * cells) : 0;
                return (
                  <div key={a.name} className="flex items-center gap-2 rounded-xl border border-amber/20 bg-raised/50 px-3 py-1.5" title={a.is_ai_model ? a.name : `${a.name}: fixture agent, not an AI model`}>
                    <Bot size={17} className="shrink-0 text-champagne" />
                    <span className="min-w-0 flex-1 truncate font-cond text-[0.98rem] text-ivory">{a.name.replace("Fixture · ", "")}{!a.is_ai_model && <span className="text-faint"> (fixture)</span>}</span>
                    <span className="flex items-center gap-1 rounded-full border border-line px-2 py-0.5 font-cond text-[0.85rem] text-ivory"><CheckCircle2 size={13} className={a.successes ? "text-ok" : "text-amber"} />{a.successes}/{a.runs}</span>
                    <span className="flex gap-0.5" aria-label={`${a.layers_passed} of ${a.layers_total} layers passed`}>
                      {Array.from({ length: cells }, (_, i) => <motion.span key={i} initial={{ scaleY: 0.3 }} animate={{ scaleY: 1 }} transition={{ delay: d(3.9) + i * 0.05 }} className={`h-3.5 w-3.5 rounded-[3px] ${i < filled ? "bg-gradient-to-b from-gold to-amber shadow-[0_0_6px_-1px_#ffb52e]" : "bg-[#5a4a38]"}`} />)}
                    </span>
                  </div>
                );
              })}
              <TransitionLink href="/evaluations" className="mt-auto inline-flex items-center gap-1 self-end font-cond text-[1.05rem] text-amber underline-offset-4 hover:underline">View Evaluations <ArrowRight size={16} /></TransitionLink>
            </div>
          </Panel>
        </motion.div>

        {/* selected checkpoint / layer detail */}
        <AnimatePresence>
          {(selected || layer) && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="widget z-20 p-4 xl:absolute xl:bottom-14 xl:left-1/2 xl:w-[420px] xl:-translate-x-1/2">
              {selected ? (
                <>
                  <div className="flex items-center justify-between gap-2"><p className="code-mono text-sm text-ivory">{selected.file}</p><button className="text-mute hover:text-gold" onClick={() => setSelected(null)} aria-label="Close">✕</button></div>
                  <p className="mt-1 text-sm text-mute">{selected.label} · {LAYER_LABEL[selected.layer] ?? selected.layer} · {selected.detail}</p>
                  <div className="mt-3 flex gap-2"><ButtonLink href={`/code-map?file=${encodeURIComponent(selected.file)}`} className="!px-3 !py-1.5 text-sm">Inspect file</ButtonLink>
                    {o?.latest_run && <ButtonLink variant="ghost" href={`/replay?run=${o.latest_run.id}`} className="!px-3 !py-1.5 text-sm">Open replay</ButtonLink>}</div>
                </>
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ---------------- bottom widgets ---------------- */}
      <motion.div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[1fr_1.2fr_1fr]" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: d(3.8), duration: 0.5 }}>
        <Panel vt="vt-tasklab" className="px-5 py-4">
          <PanelHeader icon={<ClipboardList size={24} />} title="Task Lab" subtitle="Turn code understanding into test tasks." href="/task-lab" vtTitle="vt-tasklab-title" />
          {o?.latest_task ? (
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] gap-4">
              <pre className="code-mono overflow-hidden rounded-xl border border-amber/20 bg-[#120c07] px-3 py-2.5 text-[13px] leading-[1.6]">
                {[`# ${o.latest_task.key.replace(/^\d+-/, "").toUpperCase()} - Field propagation`, ...(o.latest_task.reference_patch ?? "").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => `+ ${l.slice(1).trim()}`).slice(0, 3)].map((l, i) => (
                  <div key={i} className="flex gap-3 truncate"><span className="w-3 text-right text-faint">{i + 1}</span><span className={i === 0 ? "text-[#7fcf8a]" : "text-ivory"}>{i === 0 ? l : <><span className="text-amber">+</span>{l.slice(1)}</>}</span></div>
                ))}
              </pre>
              <ul className="flex flex-col justify-center gap-2.5 font-cond text-[1.02rem]">
                {([["Baseline", o.latest_task.gates?.[0]?.passed], ["Reference", o.latest_task.gates?.[2]?.passed], ["Quality Gates", o.latest_task.status === "certified"]] as const).map(([label, ok]) => (
                  <li key={label} className="flex items-center gap-2 text-ivory">{ok ? <CheckCircle2 size={19} className="fill-amber text-obsidian" /> : <Circle size={19} className="text-faint" />}{label}</li>
                ))}
              </ul>
            </div>
          ) : <p className="mt-4 text-sm text-mute">{busy ? "Generating tasks from the data paths…" : "No tasks yet."}</p>}
        </Panel>

        <Panel vt="vt-replay" className="px-5 py-4">
          <PanelHeader icon={<Play size={24} />} title="Agent Replay" subtitle="Step through the agent's execution and see where it went wrong." href={o?.latest_run ? `/replay?run=${o.latest_run.id}` : "/replay"} vtTitle="vt-replay-title" />
          {o?.latest_run ? <MiniTimeline ov={o} onPlay={() => setPlayKey((k) => k + 1)} /> : <p className="mt-4 text-sm text-mute">Run an evaluation to record a replay.</p>}
        </Panel>

        <Panel vt="vt-insights" className="px-5 py-4">
          <PanelHeader icon={<Sparkles size={24} />} title="Insights" subtitle="Identify weak spots and improve agent performance." href="/insights" vtTitle="vt-insights-title" />
          {o?.insight.weakest && o.insight.weakest.failure_rate > 0 ? (
            <TransitionLink href="/insights" className="mt-3 flex gap-3 rounded-2xl border-2 border-amber/80 bg-gradient-to-b from-amber/15 to-amber/5 p-4 shadow-[0_0_24px_-8px_#ffb52e] transition hover:border-gold">
              <AlertTriangle size={34} className="mt-0.5 shrink-0 text-amber" />
              <div>
                <p className="font-cond text-[1.12rem] font-semibold leading-snug text-ivory">{LAYER_LABEL[o.insight.weakest.layer] ?? o.insight.weakest.layer} layer has the highest task failure rate.</p>
                <p className="mt-1 font-cond text-[0.95rem] text-mute">{o.insight.weakest.most_missed_file ? `${o.insight.weakest.most_missed_file} is the file agents miss most often.` : o.insight.recommendations[0]?.detail}{o.insight.scope.ai_model_runs === 0 ? " Fixture runs only." : ""}</p>
              </div>
            </TransitionLink>
          ) : <p className="mt-4 text-sm text-mute">Insights appear once evaluation runs exist.</p>}
        </Panel>
      </motion.div>
      </FitToViewport>
    </>
  );
}

function MiniTimeline({ ov, onPlay }: { ov: Overview; onPlay: () => void }) {
  const run = ov.latest_run!;
  const read = (run.metrics?.files_read as string[]) ?? [];
  const edited = new Set((run.metrics?.files_edited as string[]) ?? []);
  const order = ov.path?.files ?? [];
  const missed = [...((run.metrics?.required_files_missed as string[]) ?? [])].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const steps = [...read.map((f) => ({ f, kind: edited.has(f) ? "Edited" : "Read" })), ...missed.filter((f) => !read.includes(f)).map((f) => ({ f, kind: "Missed" }))].slice(0, 4);
  return (
    <div className="mt-3">
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        <button onClick={onPlay} aria-label="Replay the trail on the globe" className="grid h-12 w-12 shrink-0 place-items-center rounded-full border-2 border-amber text-amber shadow-[0_0_18px_-4px_#ffb52e] transition hover:bg-amber/10"><Play size={20} className="fill-amber" /></button>
        {steps.map((s, i) => (
          <motion.div key={i} className="flex shrink-0 items-center gap-2" initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.15 * i }}>
            <ChevronRight size={16} className="text-amber" />
            <div className={`rounded-xl border px-3 py-1.5 font-cond text-[0.95rem] leading-tight ${s.kind === "Missed" ? "border-bad bg-gradient-to-b from-bad/80 to-bad/50 text-ivory shadow-[0_0_16px_-4px_#ef4444]" : "border-amber/25 bg-raised/70 text-ivory"}`}>
              <span className="flex items-center gap-1.5">{s.kind === "Missed" ? <XCircle size={15} /> : <CheckCircle2 size={15} className="text-ok" />}{s.kind}</span>
              <span className="block text-[0.9rem] text-ivory/90">{s.f.split("/").pop()}</span>
            </div>
          </motion.div>
        ))}
      </div>
      <p className="mt-2 flex flex-wrap items-center gap-2 font-cond text-sm text-mute">
        {run.success === false ? "Latest failed run" : "Run"} #{run.id} · {run.agent.name} · {run.metrics?.layers_passed as number}/{run.metrics?.layers_total as number} layers
        {!run.agent.is_ai_model && <DemoBadge />}
      </p>
    </div>
  );
}
