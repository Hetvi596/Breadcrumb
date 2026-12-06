"use client";
import gsap from "gsap";
import { useEffect, useRef } from "react";

/**
 * The golden light arcs from the reference, sweeping in from both sides behind the content.
 * GSAP drives one slow travelling highlight per arc and a gentle pointer parallax. Static under reduced motion.
 */
export function AmbientCurves({ variant = "app" }: { variant?: "app" | "landing" }) {
  const root = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const svg = root.current;
    if (!svg || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.utils.toArray<SVGPathElement>(".bc-arc-glint").forEach((p, i) => {
        const len = p.getTotalLength();
        gsap.set(p, { strokeDasharray: `${len * 0.14} ${len}`, strokeDashoffset: len * 1.14 });
        gsap.to(p, { strokeDashoffset: 0, duration: 9 + i * 2.5, ease: "sine.inOut", repeat: -1, repeatDelay: 3 + i, delay: 1.2 + i * 1.6 });
      });
      gsap.to(".bc-arc-base", { opacity: 0.85, duration: 6, yoyo: true, repeat: -1, ease: "sine.inOut", stagger: 1.5 });
    }, svg);
    const qx = gsap.quickTo(svg, "x", { duration: 1.6, ease: "power3.out" });
    const qy = gsap.quickTo(svg, "y", { duration: 1.6, ease: "power3.out" });
    const move = (e: PointerEvent) => { qx((e.clientX / window.innerWidth - 0.5) * -14); qy((e.clientY / window.innerHeight - 0.5) * -8); };
    window.addEventListener("pointermove", move, { passive: true });
    return () => { window.removeEventListener("pointermove", move); ctx.revert(); };
  }, []);
  const y = variant === "landing" ? 260 : 230;
  return (
    <svg ref={root} aria-hidden="true" className="pointer-events-none fixed inset-0 -z-0 h-full w-full" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMin slice">
      <defs>
        <linearGradient id="arcL" x1="0" x2="1"><stop offset="0" stopColor="#ffb52e" stopOpacity="0.9" /><stop offset="0.55" stopColor="#d98b25" stopOpacity="0.35" /><stop offset="1" stopColor="#d98b25" stopOpacity="0" /></linearGradient>
        <linearGradient id="arcR" x1="1" x2="0"><stop offset="0" stopColor="#ffb52e" stopOpacity="0.9" /><stop offset="0.55" stopColor="#d98b25" stopOpacity="0.35" /><stop offset="1" stopColor="#d98b25" stopOpacity="0" /></linearGradient>
        <filter id="arcBlur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="6" /></filter>
        <radialGradient id="arcHaze" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#ff9a1f" stopOpacity="0.16" /><stop offset="1" stopColor="#ff9a1f" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx="60" cy={y + 30} rx="300" ry="120" fill="url(#arcHaze)" />
      <ellipse cx="1540" cy={y + 30} rx="300" ry="120" fill="url(#arcHaze)" />
      {[0, 1].map((side) => {
        const d = side === 0 ? `M-40 ${y + 90} C 120 ${y - 10}, 280 ${y - 40}, 520 ${y - 60}` : `M1640 ${y + 90} C 1480 ${y - 10}, 1320 ${y - 40}, 1080 ${y - 60}`;
        const d2 = side === 0 ? `M-40 ${y + 120} C 160 ${y + 40}, 340 ${y + 10}, 600 ${y}` : `M1640 ${y + 120} C 1440 ${y + 40}, 1260 ${y + 10}, 1000 ${y}`;
        const grad = side === 0 ? "url(#arcL)" : "url(#arcR)";
        return (
          <g key={side}>
            <path d={d} fill="none" stroke={grad} strokeWidth="10" filter="url(#arcBlur)" opacity="0.55" className="bc-arc-base" />
            <path d={d} fill="none" stroke={grad} strokeWidth="1.6" opacity="0.9" />
            <path d={d2} fill="none" stroke={grad} strokeWidth="0.8" opacity="0.4" />
            <path d={d} fill="none" stroke="#fff1c8" strokeWidth="2.2" strokeLinecap="round" opacity="0.85" className="bc-arc-glint" />
          </g>
        );
      })}
    </svg>
  );
}
