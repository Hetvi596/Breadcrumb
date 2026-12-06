"use client";
import { motion } from "framer-motion";
import { BarChart3, Bell, BookOpen, ClipboardList, FolderGit2, FolderPlus, Home, Lightbulb, Menu, PlayCircle, Settings, Waypoints, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { API_URL, TEAM_MODE, post } from "@/lib/api";
import { useCurrentRepo, useRefreshAfterAnalysis, useRuns } from "@/lib/hooks";
import { useWorkspace } from "@/lib/store";
import { Wordmark } from "./Logo";
import { NavigationSignal, TransitionLink } from "./TransitionLink";

const LINKS = [
  { href: "/command", label: "Command Center", icon: Home },
  { href: "/code-map", label: "Code Map", icon: Waypoints },
  { href: "/task-lab", label: "Task Lab", icon: ClipboardList },
  { href: "/evaluations", label: "Evaluations", icon: BarChart3 },
  { href: "/replay", label: "Agent Replay", icon: PlayCircle },
  { href: "/insights", label: "Insights", icon: Lightbulb },
];

function useOutside(ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    const f = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("mousedown", f);
    document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", f); document.removeEventListener("keydown", k); };
  }, [ref, close]);
}

export function TopNav() {
  const path = usePathname();
  const { repo } = useCurrentRepo();
  useRefreshAfterAnalysis();
  const setNewProject = useWorkspace((s) => s.setNewProject);
  const runs = useRuns(repo?.id);
  const [open, setOpen] = useState<"bell" | "profile" | "menu" | null>(null);
  const [animateLogo, setAnimateLogo] = useState(false);
  useEffect(() => { if (!sessionStorage.getItem("bc-logo")) { sessionStorage.setItem("bc-logo", "1"); setAnimateLogo(true); } }, []);
  const right = useRef<HTMLDivElement>(null);
  useOutside(right, () => setOpen(null));
  const recent = (runs.data?.items ?? []).slice(0, 6);
  const active = recent.filter((r) => r.status === "running" || r.status === "queued").length;
  return (
    <nav aria-label="Main" className="sticky top-0 z-40 border-b border-amber/25 bg-[#0d0a07]/88 backdrop-blur-md shadow-[0_1px_0_rgb(255_181_46/0.08),0_10px_30px_-20px_#ffb52e]">
      <NavigationSignal />
      <div className="mx-auto flex h-[58px] max-w-[1640px] items-center gap-3 px-4 md:px-6">
        <Link href="/" className="shrink-0 pr-2" aria-label="Breadcrumb home"><Wordmark key={animateLogo ? "intro" : "still"} size={24} animate={animateLogo} /></Link>
        <div className="mx-3 hidden h-8 w-px bg-amber/25 lg:block" />
        <ul className="hidden flex-1 items-center justify-between gap-1 lg:flex xl:pr-10">
          {LINKS.map(({ href, label, icon: Icon }) => {
            const on = path.startsWith(href);
            return (
              <li key={href} className="relative">
                {on && <motion.span layoutId="nav-active" className="nav-active absolute inset-0 rounded-full" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                <TransitionLink href={href} aria-current={on ? "page" : undefined}
                  className={`relative flex items-center gap-2 whitespace-nowrap rounded-full px-4 py-1.5 font-cond text-[1.02rem] font-medium transition ${on ? "text-ivory" : "text-champagne/85 hover:text-gold"}`}>
                  <Icon size={18} />{label}
                </TransitionLink>
              </li>
            );
          })}
        </ul>
        <div ref={right} className="ml-auto flex items-center gap-3 lg:ml-0">
          <div className="mx-1 hidden h-9 w-px bg-amber/25 lg:block" />
          <div className="relative">
            <button aria-label="Notifications" aria-expanded={open === "bell"} onClick={() => setOpen(open === "bell" ? null : "bell")} className="relative grid h-10 w-10 place-items-center rounded-full text-champagne hover:text-gold">
              <Bell size={21} />
              {active > 0 && <span className="absolute right-2 top-1.5 h-2.5 w-2.5 rounded-full bg-amber shadow-[0_0_8px_#ffb52e]" />}
            </button>
            {open === "bell" && (
              <div className="widget absolute right-0 mt-2 w-80 p-3 text-sm" role="dialog" aria-label="Recent runs">
                <p className="mb-2 font-cond text-amber">Recent evaluation runs</p>
                {recent.length === 0 && <p className="text-faint">No runs yet.</p>}
                {recent.map((r) => (
                  <Link key={r.id} href={`/replay?run=${r.id}`} onClick={() => setOpen(null)} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-raised">
                    <span className="truncate">#{r.id} {r.agent.name}</span>
                    <span className={r.success ? "text-ok" : r.status === "done" ? "text-bad" : "text-amber"}>{r.status === "done" ? (r.success ? "passed" : "failed") : r.status}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="relative">
            <button aria-label="Profile and workspace menu" aria-expanded={open === "profile"} onClick={() => setOpen(open === "profile" ? null : "profile")}
              className="icon-orb h-10 w-10 font-serif text-xl font-bold">B</button>
            {open === "profile" && (
              <div className="widget absolute right-0 mt-2 w-60 p-2 text-sm" role="menu">
                <p className="px-3 pb-2 pt-1 text-faint">{TEAM_MODE ? "Team workspace" : "Signed in as local user"}</p>
                <button role="menuitem" onClick={() => { setOpen(null); setNewProject(true); }} className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-raised"><FolderPlus size={16} className="text-amber" />New project</button>
                {[{ href: "/repositories", label: "Repositories", icon: FolderGit2 }, { href: "/settings", label: "Settings", icon: Settings }].map(({ href, label, icon: Icon }) => (
                  <Link key={href} role="menuitem" href={href} onClick={() => setOpen(null)} className="flex items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-raised"><Icon size={16} className="text-amber" />{label}</Link>
                ))}
                <a role="menuitem" href={`${API_URL}/docs`} target="_blank" rel="noreferrer" className="flex items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-raised"><BookOpen size={16} className="text-amber" />API documentation</a>
                {TEAM_MODE && <button role="menuitem" className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-raised" onClick={async () => { try { await post("/auth/logout"); } finally { sessionStorage.removeItem("breadcrumb_token"); window.location.assign("/login"); } }}>Sign out</button>}
              </div>
            )}
          </div>
          <div className="relative lg:hidden">
            <button aria-label="Open navigation" aria-expanded={open === "menu"} onClick={() => setOpen(open === "menu" ? null : "menu")} className="grid h-10 w-10 place-items-center rounded-full border border-amber/40 text-champagne">
              {open === "menu" ? <X size={19} /> : <Menu size={19} />}
            </button>
            {open === "menu" && (
              <ul className="widget absolute right-0 mt-2 w-64 p-2">
                {LINKS.map(({ href, label, icon: Icon }) => (
                  <li key={href}><Link href={href} onClick={() => setOpen(null)} aria-current={path.startsWith(href) ? "page" : undefined}
                    className={`flex items-center gap-2.5 rounded-xl px-3 py-2.5 font-cond text-[1.02rem] ${path.startsWith(href) ? "nav-active" : "text-champagne hover:bg-raised"}`}><Icon size={17} />{label}</Link></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
