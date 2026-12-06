"use client";
import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, PlayCircle, Radar, ShieldCheck, Waypoints } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AmbientCurves } from "@/components/AmbientCurves";
import { Wordmark } from "@/components/Logo";
import { useTransitionNavigate } from "@/components/TransitionLink";

/** One trail across the architecture: a pulse visits each file checkpoint and stops at the dependency the agent missed. */
const STOPS = [
  { x: 70, y: 168, file: "routes.py", layer: "API" },
  { x: 230, y: 96, file: "schemas.py", layer: "Validation" },
  { x: 400, y: 150, file: "services.py", layer: "Business logic" },
  { x: 570, y: 82, file: "repositories.py", layer: "Data access" },
  { x: 740, y: 138, file: "models.py", layer: "Models", miss: true },
  { x: 900, y: 70, file: "reports.py", layer: "Reporting", miss: true },
];
const TRAIL = STOPS.map((p, i) => (i === 0 ? `M${p.x} ${p.y}` : `C${STOPS[i - 1].x + 70} ${STOPS[i - 1].y} ${p.x - 70} ${p.y} ${p.x} ${p.y}`)).join(" ");

function HeroTrail() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(reduce ? 4 : -1);
  useEffect(() => {
    if (reduce) return;
    let i = -1;
    const id = setInterval(() => { i = i >= 5 ? -1 : i + 1; setStep(i); }, 900);
    return () => clearInterval(id);
  }, [reduce]);
  const reachedUpTo = Math.min(step, 3);
  return (
    <svg viewBox="0 0 970 230" className="w-full" role="img" aria-label="An agent's trail through API, validation, business logic and data access, stopping before the models file it never opened">
      <defs>
        <linearGradient id="heroTrail" x1="0" x2="1"><stop offset="0" stopColor="#b97519" /><stop offset="0.5" stopColor="#ffb52e" /><stop offset="1" stopColor="#ffd36b" /></linearGradient>
        <filter id="heroGlow" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="4" result="b" /><feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge></filter>
      </defs>
      <path d={TRAIL} fill="none" stroke="#49351f" strokeWidth="2" strokeDasharray="3 7" />
      <motion.path d={TRAIL} fill="none" stroke="url(#heroTrail)" strokeWidth="4" strokeLinecap="round" filter="url(#heroGlow)"
        initial={{ pathLength: 0 }} animate={{ pathLength: step < 0 ? 0 : [0.02, 0.24, 0.44, 0.62, 0.62, 0.62][Math.max(0, Math.min(5, step))] }} transition={{ duration: 0.8, ease: "easeInOut" }} />
      {STOPS.map((s, i) => {
        const reached = i <= reachedUpTo;
        const failed = s.miss && step >= 4;
        return (
          <g key={s.file}>
            {failed && i === 4 && <circle cx={s.x} cy={s.y} r="14" fill="none" stroke="#ef4444" strokeWidth="2"><animate attributeName="r" values="14;30" dur="1.6s" repeatCount="indefinite" /><animate attributeName="opacity" values="0.8;0" dur="1.6s" repeatCount="indefinite" /></circle>}
            <circle cx={s.x} cy={s.y} r={reached || failed ? 13 : 10} fill="#0d0a07" stroke={failed ? "#ef4444" : reached ? "#ffb52e" : "#5a4a38"} strokeWidth="3" filter={reached || failed ? "url(#heroGlow)" : undefined} style={{ transition: "all 300ms" }} />
            {reached && !failed && <circle cx={s.x} cy={s.y} r="5" fill="#fff4e5" />}
            {failed && <text x={s.x} y={s.y + 5} textAnchor="middle" fontSize="14" fontWeight="700" fill="#ef4444">✕</text>}
            <text x={s.x} y={s.y + 36} textAnchor="middle" fontSize="15" fill={failed ? "#ff8f8f" : "#fff4e5"} fontFamily="JetBrains Mono, monospace">{s.file}</text>
            <text x={s.x} y={s.y + 54} textAnchor="middle" fontSize="13" fill="#8c8073" fontFamily="Barlow Semi Condensed, sans-serif">{s.layer}</text>
          </g>
        );
      })}
    </svg>
  );
}

const POINTS = [
  { icon: Waypoints, title: "Map the data path", body: "Static analysis, confirmed by running the repository's own tests." },
  { icon: ShieldCheck, title: "Certify every task", body: "Seven gates, including mutants and cheating attempts." },
  { icon: Radar, title: "Replay every run", body: "Each read and edit, and the exact file an agent never opened." },
];

export default function Landing() {
  const go = useTransitionNavigate();
  const [entering, setEntering] = useState(false);
  const enter = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setEntering(true);
    setTimeout(() => go("/command", { kind: "enter", origin: { x: r.left + r.width / 2, y: r.top + r.height / 2 } }), 380);
  };
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden">
      <AmbientCurves variant="landing" />
      <header className="relative z-10 mx-auto flex w-full max-w-[1400px] items-center justify-between px-6 py-5">
        <Wordmark size={30} animate />
        <nav aria-label="Landing" className="flex items-center gap-6 font-cond text-[1.02rem] text-champagne/85">
          <Link href="/repositories" className="hidden hover:text-gold sm:inline">Repositories</Link>
          <a href="http://localhost:8000/docs" className="hidden hover:text-gold sm:inline">API</a>
          <Link href="/command" className="rounded-full border border-amber/60 px-4 py-1.5 text-ivory hover:bg-amber/10">Sign in</Link>
        </nav>
      </header>

      <main id="main" className="relative z-10 mx-auto flex w-full max-w-[1400px] flex-1 flex-col items-center px-6 pb-8 text-center">
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.3 }} className="mt-4 font-cond text-[1rem] font-semibold uppercase tracking-[0.2em] text-amber">Every agent leaves a trace. We make it visible.</motion.p>
        <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45, duration: 0.6 }}
          className="mt-4 font-serif text-[clamp(2.6rem,5.4vw,4.8rem)] font-bold italic leading-[1.02] text-ivory [text-wrap:balance]">
          Every change leaves a trail.<br /><span className="text-amber [text-shadow:0_0_30px_rgb(255_181_46/0.35)]">See where agents lose it.</span>
        </motion.h1>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }} className="mt-4 max-w-2xl font-cond text-[1.25rem] leading-snug text-mute">
          Breadcrumb maps how data moves through your codebase, turns those paths into verified coding tasks, and shows where AI agents succeed or fail.
        </motion.p>

        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 }} className="mt-7 flex flex-wrap justify-center gap-3">
          <button onClick={enter} disabled={entering} className="btn-amber group relative inline-flex items-center gap-2 overflow-hidden rounded-full px-7 py-3 font-cond text-[1.12rem] font-semibold">
            <span className={`absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/70 to-transparent ${entering ? "animate-[bc-sweep_380ms_ease-in_forwards]" : "-translate-x-full group-hover:animate-[bc-sweep_900ms_ease-in-out]"}`} />
            <span className="relative">Enter Workspace</span><ArrowRight size={18} className="relative" />
          </button>
          <Link href="/replay" className="btn-ghost inline-flex items-center gap-2 rounded-full px-6 py-3 font-cond text-[1.08rem] font-semibold hover:border-gold"><PlayCircle size={18} />Watch Demo</Link>
        </motion.div>

        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.1, duration: 0.8 }} className="widget mt-9 w-full max-w-[1060px] px-6 pb-3 pt-5">
          <div className="flex items-center justify-between font-cond text-[0.9rem]"><span className="text-amber">Agent trail · add a currency to every order</span><span className="text-faint">Illustration</span></div>
          <HeroTrail />
        </motion.div>

        <ul className="mt-7 grid w-full max-w-[1060px] gap-4 text-left sm:grid-cols-3">
          {POINTS.map(({ icon: Icon, title, body }, i) => (
            <motion.li key={title} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.3 + i * 0.1 }} className="flex items-start gap-3">
              <span className="icon-orb h-10 w-10 shrink-0"><Icon size={19} /></span>
              <span><span className="block font-serif text-[1.3rem] font-bold text-ivory">{title}</span><span className="block font-cond text-[0.98rem] text-mute">{body}</span></span>
            </motion.li>
          ))}
        </ul>
      </main>
      <footer className="relative z-10 border-t border-amber/15 py-4 text-center font-cond text-sm text-faint">Breadcrumb · Map. Test. Diagnose. Improve.</footer>
    </div>
  );
}
