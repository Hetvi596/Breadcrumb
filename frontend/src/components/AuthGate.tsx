"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getToken, TEAM_MODE } from "@/lib/api";

export function AuthGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(!TEAM_MODE);
  const router = useRouter();
  useEffect(() => {
    if (!TEAM_MODE) return;
    if (!getToken()) router.replace("/login");
    else setReady(true);
  }, [router]);
  return ready ? <>{children}</> : null;
}
