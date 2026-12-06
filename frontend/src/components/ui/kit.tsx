"use client";
import { motion } from "framer-motion";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleDashed, Loader2, XCircle } from "lucide-react";
import Link from "next/link";
import { TransitionLink } from "../TransitionLink";
import type { ReactNode } from "react";

/** Flat readable panel; the border lights up around the pointer. */
export function Panel({ children, className = "", as: As = "section", vt, style, ...rest }: { children: ReactNode; className?: string; as?: "section" | "div" | "article"; vt?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <As
      {...rest}
      style={{ ...style, ...(vt ? { viewTransitionName: vt } : {}) }}
      className={`widget panel-glow ${className}`}
      onPointerMove={(e: React.PointerEvent<HTMLElement>) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
      }}
    >
      {children}
    </As>
  );
}

export function PanelHeader({ icon, title, subtitle, href, action, vtTitle }: { icon?: ReactNode; title: string; subtitle?: string; href?: string; action?: ReactNode; vtTitle?: string }) {
  return (
    <div className="flex items-start gap-3">
      {icon && <div className="icon-orb mt-0.5 h-12 w-12 shrink-0">{icon}</div>}
      <div className="min-w-0 flex-1">
        <h2 className="font-serif text-[1.7rem] font-bold leading-tight text-ivory" style={{ viewTransitionName: vtTitle }}>{title}</h2>
        {subtitle && <p className="mt-0.5 line-clamp-2 font-cond text-[0.98rem] leading-snug text-mute">{subtitle}</p>}
      </div>
      {action}
      {href && (
        <TransitionLink href={href} aria-label={`Open ${title}`} className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-amber/40 bg-raised/60 text-champagne transition hover:border-gold hover:text-gold hover:shadow-[0_0_16px_-4px_#ffb52e]">
          <ArrowRight size={18} />
        </TransitionLink>
      )}
    </div>
  );
}

export function StatusChip({ status }: { status: string }) {
  const map: Record<string, [string, string, ReactNode]> = {
    certified: ["Certified", "text-ok border-ok/40 bg-ok/10", <CheckCircle2 key="i" size={13} />],
    done: ["Done", "text-ok border-ok/40 bg-ok/10", <CheckCircle2 key="i" size={13} />],
    ready: ["Ready", "text-ok border-ok/40 bg-ok/10", <CheckCircle2 key="i" size={13} />],
    rejected: ["Rejected", "text-bad border-bad/40 bg-bad/10", <XCircle key="i" size={13} />],
    failed: ["Failed", "text-bad border-bad/40 bg-bad/10", <XCircle key="i" size={13} />],
    error: ["Error", "text-bad border-bad/40 bg-bad/10", <XCircle key="i" size={13} />],
    cancelled: ["Cancelled", "text-mute border-line bg-night", <CircleDashed key="i" size={13} />],
    candidate: ["Candidate", "text-champagne border-line bg-night", <CircleDashed key="i" size={13} />],
  };
  const busy = ["running", "queued", "certifying", "analysing", "generating"].includes(status);
  const [label, cls, icon] = map[status] ?? [status.charAt(0).toUpperCase() + status.slice(1), "text-amber border-amber/40 bg-amber/10", <Loader2 key="i" size={13} className={busy ? "animate-spin" : ""} />];
  return <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-cond text-[0.8rem] font-medium ${cls}`}>{icon}{label}</span>;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line px-6 py-10 text-center">
      <TrailLoader still />
      <p className="font-serif text-xl italic text-champagne">{title}</p>
      {children && <div className="max-w-md text-sm text-mute">{children}</div>}
      {action}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <div role="alert" className="flex items-start gap-3 rounded-xl border border-bad/40 bg-bad/10 px-4 py-3 text-sm text-ivory">
      <AlertTriangle size={18} className="mt-0.5 shrink-0 text-bad" />
      <span>{msg}</span>
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-ember/80 ${className}`} />;
}

/** Branded loader: checkpoints light up along the trail. `label` should name the real stage. */
export function TrailLoader({ label, still = false }: { label?: string; still?: boolean }) {
  const dots = [[8, 26, 2], [22, 16, 2.6], [38, 12, 3.2], [54, 16, 3.8], [70, 24, 4.6]];
  return (
    <div className="flex flex-col items-center gap-2" role={label ? "status" : undefined}>
      <svg viewBox="0 0 80 34" width={92} height={40} aria-hidden="true">
        <path d="M8 26 C18 14 30 10 40 12 C52 14 62 18 70 24" fill="none" stroke="#49351f" strokeWidth="1.2" />
        {dots.map(([x, y, r], i) => (
          <motion.circle key={i} cx={x} cy={y} r={r} fill="#ffb52e"
            animate={still ? undefined : { opacity: [0.2, 1, 0.2] }} initial={{ opacity: still ? 0.35 + i * 0.13 : 0.2 }}
            transition={still ? undefined : { duration: 1.4, repeat: Infinity, delay: i * 0.18 }} />
        ))}
      </svg>
      {label && <span className="font-cond text-sm text-mute">{label}</span>}
    </div>
  );
}

export function ButtonLink({ href, children, variant = "amber", className = "" }: { href: string; children: ReactNode; variant?: "amber" | "ghost"; className?: string }) {
  return (
    <Link href={href} className={`inline-flex items-center justify-center gap-2 rounded-full px-5 py-2.5 font-cond text-[0.98rem] font-semibold transition hover:brightness-110 ${variant === "amber" ? "btn-amber" : "btn-ghost hover:border-amber"} ${className}`}>
      {children}
    </Link>
  );
}

export function Button({ children, variant = "amber", className = "", ...rest }: { variant?: "amber" | "ghost" | "danger" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const v = variant === "amber" ? "btn-amber" : variant === "danger" ? "border border-bad/50 text-bad hover:bg-bad/10" : "btn-ghost hover:border-amber";
  return (
    <button {...rest} className={`inline-flex items-center justify-center gap-2 rounded-full px-4 py-2 font-cond text-[0.95rem] font-semibold transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 ${v} ${className}`}>
      {children}
    </button>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <span className="font-cond text-[0.78rem] font-medium tracking-[0.06em] text-amber/90">{children}</span>;
}

export function Select({ label, children, ...rest }: { label: string } & React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <label className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      <select {...rest} className="rounded-xl border border-line bg-night px-3 py-2 text-sm text-ivory outline-none focus:border-amber">{children}</select>
    </label>
  );
}

export function PageTitle({ eyebrow, title, children, right, vt }: { eyebrow: string; title: string; children?: ReactNode; right?: ReactNode; vt?: string }) {
  return (
    <motion.header initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <span className="font-cond text-[0.85rem] font-semibold uppercase tracking-[0.14em] text-amber">{eyebrow}</span>
        <h1 className="font-serif text-[2.7rem] font-bold italic leading-[1.05] text-ivory" style={vt ? { viewTransitionName: vt } : undefined}>{title}</h1>
        {children && <p className="mt-1.5 max-w-2xl text-[1.02rem] text-mute">{children}</p>}
      </div>
      {right}
    </motion.header>
  );
}

export function DemoBadge() {
  return <span className="rounded-full border border-champagne/30 bg-champagne/5 px-2 py-0.5 font-cond text-[0.72rem] text-champagne">Fixture agent, not an AI model</span>;
}
