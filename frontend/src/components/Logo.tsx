"use client";
import { motion, useReducedMotion } from "framer-motion";

/** Breadcrumb mark: a curved golden trail with checkpoints that grow and brighten toward the present. */
const TRAIL = "M60 5 C50 1 34 5 26 12 C16 21 12 33 22 39 C31 44 45 44 58 41";
const DOTS: Array<[number, number, number, string]> = [
  [56, 3.6, 0.9, "#f5d394"],
  [44, 3.4, 1.2, "#f5d394"],
  [31, 8.2, 1.7, "#ffb52e"],
  [17.6, 26, 2.5, "#ffb52e"],
  [27, 40.6, 3.0, "#ffc451"],
  [40.5, 42.4, 3.5, "#ffd98a"],
  [56, 41.2, 4.4, "#fff4e5"],
];

export function LogoMark({ size = 40, animate = false }: { size?: number; animate?: boolean }) {
  const reduce = useReducedMotion();
  const play = animate && !reduce;
  return (
    <svg viewBox="0 0 64 48" width={size} height={(size * 48) / 64} aria-hidden="true" className="overflow-visible">
      <defs>
        <linearGradient id="bc-trail" x1="0" x2="1">
          <stop offset="0" stopColor="#d98b25" stopOpacity="0.35" />
          <stop offset="0.6" stopColor="#ffb52e" />
          <stop offset="1" stopColor="#fff4e5" />
        </linearGradient>
        <filter id="bc-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      <motion.path d={TRAIL} fill="none" stroke="url(#bc-trail)" strokeWidth={1.3} strokeLinecap="round"
        initial={play ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: "easeInOut" }} />
      {DOTS.map(([x, y, r, c], i) => (
        <motion.circle key={i} cx={x} cy={y} r={r} fill={c} filter={i > 2 ? "url(#bc-glow)" : undefined}
          initial={play ? { opacity: 0, scale: 0.2 } : false} animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: play ? 0.25 + i * 0.12 : 0, duration: 0.35 }} style={{ transformOrigin: `${x}px ${y}px` }} />
      ))}
      {play && (
        <motion.circle r={1.8} fill="#fff4e5" filter="url(#bc-glow)" initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: 1.5, delay: 0.15, times: [0, 0.1, 0.85, 1] }}>
          <animateMotion dur="1.4s" begin="0.15s" path={TRAIL} fill="freeze" />
        </motion.circle>
      )}
    </svg>
  );
}

export function Wordmark({ size = 26, animate = false, underline = true }: { size?: number; animate?: boolean; underline?: boolean }) {
  return (
    <span className="relative inline-flex items-center gap-2.5" aria-label="Breadcrumb">
      <LogoMark size={size * 1.55} animate={animate} />
      <span className="relative">
        <span className="font-serif italic font-semibold tracking-[-0.01em] text-ivory" style={{ fontSize: size, lineHeight: 1 }}>Breadcrumb</span>
        {underline && (
          <svg viewBox="0 0 200 10" className="absolute left-[6%] -bottom-[0.42em] w-[96%]" aria-hidden="true">
            <motion.path d="M2 7 C60 1 140 1 198 5" fill="none" stroke="url(#bc-under)" strokeWidth="1.4" strokeLinecap="round"
              initial={animate ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 0.9, delay: 0.9, ease: "easeInOut" }} />
            <defs><linearGradient id="bc-under" x1="0" x2="1"><stop offset="0" stopColor="#ffb52e" stopOpacity="0" /><stop offset="0.5" stopColor="#ffb52e" /><stop offset="1" stopColor="#ffb52e" stopOpacity="0" /></linearGradient></defs>
          </svg>
        )}
      </span>
    </span>
  );
}
