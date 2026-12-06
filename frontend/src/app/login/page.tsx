"use client";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_URL, TEAM_MODE } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  useEffect(() => { if (!TEAM_MODE) router.replace("/command"); }, [router]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true); setError("");
    try {
      const res = await fetch(`${API_URL}/api/v1/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, password }) });
      if (!res.ok) throw new Error(res.status === 401 ? "Incorrect username or password." : "Sign-in failed. Check that the API is running.");
      const data = await res.json();
      sessionStorage.setItem("breadcrumb_token", data.token);
      router.replace("/command");
    } catch (err) { setError(err instanceof Error ? err.message : "Sign-in failed."); }
    finally { setPending(false); }
  }
  if (!TEAM_MODE) return null;
  return <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
    <form onSubmit={submit} className="widget space-y-5 p-7">
      <h1 className="font-serif text-4xl text-ivory">Sign in to Breadcrumb</h1>
      <label className="block text-sm text-champagne">Username<input autoComplete="username" required value={name} onChange={e => setName(e.target.value)} className="mt-2 w-full rounded-xl border border-line bg-night px-3 py-2 text-ivory" /></label>
      <label className="block text-sm text-champagne">Password<input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className="mt-2 w-full rounded-xl border border-line bg-night px-3 py-2 text-ivory" /></label>
      {error && <p role="alert" className="text-bad">{error}</p>}
      <button disabled={pending} className="rounded-xl bg-amber px-5 py-2 font-semibold text-night disabled:opacity-60">{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  </main>;
}
