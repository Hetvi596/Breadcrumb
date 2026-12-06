"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ComponentProps } from "react";

/**
 * Shared-element navigation with the View Transitions API. Elements that carry the same
 * `view-transition-name` on both pages (a widget and the page it opens) morph into each other.
 * Browsers without the API, and users who prefer reduced motion, get an ordinary navigation.
 */
let resolveNav: (() => void) | null = null;
let skipActive: (() => void) | null = null;

export function NavigationSignal() {
  const path = usePathname();
  useEffect(() => {
    if (resolveNav) {
      const done = resolveNav;
      resolveNav = null;
      // View transitions suspend rendering while this promise is pending.
      // Waiting for an animation frame here can deadlock the DOM update.
      done();
    }
  }, [path]);
  return null;
}

type DocWithVT = Document & { startViewTransition?: (cb: () => Promise<void>) => {
  ready: Promise<void>; finished: Promise<void>; skipTransition: () => void;
} };

export function useTransitionNavigate() {
  const router = useRouter();
  const path = usePathname();
  return (href: string, opts?: { kind?: "enter"; origin?: { x: number; y: number } }) => {
    skipActive?.();
    const doc = document as DocWithVT;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || reduce || ((path === "/command" || href === "/command") && opts?.kind !== "enter")) { router.push(href); return; }
    const html = document.documentElement;
    if (opts?.kind) html.dataset.vt = opts.kind;
    if (opts?.origin) { html.style.setProperty("--vt-x", `${opts.origin.x}px`); html.style.setProperty("--vt-y", `${opts.origin.y}px`); }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let release: (() => void) | undefined;
    let navigated = false;
    let stopped = false;
    const navigate = () => { if (!navigated) { navigated = true; router.push(href); } };
    const clean = () => {
      clearTimeout(timer);
      release?.();
      if (skipActive === stop) {
        skipActive = null;
        delete html.dataset.vt;
        html.style.removeProperty("--vt-x");
        html.style.removeProperty("--vt-y");
      }
    };
    let stop = () => {};
    try {
      const t = doc.startViewTransition(() => new Promise<void>((resolve) => {
        release = () => { if (resolveNav === release) resolveNav = null; resolve(); };
        resolveNav = release;
        navigate();
        if (stopped) release();
      }));
      stop = () => { stopped = true; t.skipTransition(); clean(); };
      skipActive = stop;
      // Cold routes can compile slowly. Navigation continues without the animation.
      timer = setTimeout(stop, 250);
      void t.ready.catch(() => { release?.(); });
      // finally() creates another rejected promise; handle both outcomes instead.
      void t.finished.then(clean, clean);
    } catch {
      clean();
      delete html.dataset.vt;
      navigate();
    }
  };
}

export function TransitionLink({ href, onClick, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const go = useTransitionNavigate();
  return (
    <Link href={href} {...rest} onClick={(e) => {
      onClick?.(e);
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0 || (rest.target && rest.target !== "_self") || rest.download) return;
      e.preventDefault();
      go(href);
    }} />
  );
}
