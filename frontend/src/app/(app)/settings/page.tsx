"use client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { CheckCircle2, CircleDashed, ShieldCheck } from "lucide-react";
import { ErrorBox, Label, PageTitle, Panel, TrailLoader } from "@/components/ui/kit";
import { api, API_URL, post } from "@/lib/api";

interface Settings {
  user: { id: number; name: string; is_admin: boolean }; team_mode: boolean; isolation: string; docker_available: boolean; allow_untrusted_execution: boolean; database: string;
  pricing: { input_usd_per_million: number | null; output_usd_per_million: number | null };
  providers: Record<string, { configured: boolean; model: string | null; key_var: string | null; model_var: string }>;
  limits: { exec_timeout_s: number; agent_max_tool_calls: number; agent_max_tokens: number };
}

export default function SettingsPage() {
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<Settings>("/settings") });
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const createUser = useMutation({ mutationFn: () => post("/auth/users", { name, password }), onSuccess: () => { setName(""); setPassword(""); } });
  const changePassword = useMutation({ mutationFn: () => post("/auth/password", { current_password: currentPassword, new_password: newPassword }), onSuccess: () => { sessionStorage.removeItem("breadcrumb_token"); window.location.assign("/login"); } });
  return (
    <>
      <PageTitle eyebrow="Settings" title="Environment and providers">Credentials live only in the backend environment. This page shows what is configured, never the secret values.</PageTitle>
      {q.isLoading && <TrailLoader label="Loading settings" />}
      {q.error && <ErrorBox error={q.error} />}
      {q.data && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel className="p-5">
            <Label>AI providers</Label>
            <ul className="mt-3 flex flex-col gap-3">
              {Object.entries(q.data.providers).map(([name, p]) => (
                <li key={name} className="flex items-start gap-3 rounded-xl border border-line bg-night/60 p-3">
                  {p.configured ? <CheckCircle2 className="mt-0.5 text-ok" size={18} /> : <CircleDashed className="mt-0.5 text-mute" size={18} />}
                  <div>
                    <p className="font-cond text-[1.02rem] capitalize text-ivory">{name} {p.model && <span className="code-mono text-xs text-champagne">{p.model}</span>}</p>
                    <p className="text-sm text-mute">{p.configured ? "Ready for evaluations." : `Set ${[p.key_var, p.model_var].filter(Boolean).join(" and ")} in backend/.env, then restart the API.`}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel className="p-5">
            <Label>Execution and security</Label>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              {[["Isolation", q.data.isolation === "container" ? "Containers (Docker)" : "Process sandbox (trusted repositories only)"], ["Docker available", q.data.docker_available ? "yes" : "no"],
                ["Untrusted execution", q.data.allow_untrusted_execution ? "enabled" : "disabled"], ["Execution timeout", `${q.data.limits.exec_timeout_s}s`],
                ["Agent tool-call budget", q.data.limits.agent_max_tool_calls], ["Agent token budget", q.data.limits.agent_max_tokens.toLocaleString()], ["Database", q.data.database], ["API", API_URL]].map(([k, v]) => (
                <div key={String(k)} className="rounded-xl border border-line bg-night/60 p-3"><dt className="font-cond text-xs text-mute">{k}</dt><dd className="mt-0.5 text-ivory">{String(v)}</dd></div>
              ))}
            </dl>
            <p className="mt-4 flex items-start gap-2 text-sm text-mute"><ShieldCheck size={16} className="mt-0.5 shrink-0 text-amber" />Signed in as “{q.data.user.name}”. Runs are scoped to this user; shared repositories are visible to project members.</p>
          </Panel>
          <Panel className="p-5">
            <Label>Evaluation pricing</Label>
            <p className="mt-2 text-sm text-mute">Cost estimates use the configured model rates. Missing rates mean the cost is unknown.</p>
            <p className="mt-2 text-sm text-ivory">Input: {q.data.pricing.input_usd_per_million == null ? "not set" : `$${q.data.pricing.input_usd_per_million} / million tokens`} · Output: {q.data.pricing.output_usd_per_million == null ? "not set" : `$${q.data.pricing.output_usd_per_million} / million tokens`}</p>
          </Panel>
          {q.data.team_mode && <Panel className="p-5">
            <Label>Change password</Label>
            <form className="mt-3 flex flex-col gap-3" onSubmit={e => { e.preventDefault(); changePassword.mutate(); }}>
              <input aria-label="Current password" type="password" autoComplete="current-password" required value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} className="rounded-xl border border-line bg-night px-3 py-2 text-ivory" />
              <input aria-label="New password" type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={e => setNewPassword(e.target.value)} className="rounded-xl border border-line bg-night px-3 py-2 text-ivory" />
              <button disabled={changePassword.isPending} className="rounded-xl bg-amber px-4 py-2 font-semibold text-night disabled:opacity-60">Change password</button>
            </form>
            {changePassword.error && <ErrorBox error={changePassword.error} />}
          </Panel>}
          {q.data.team_mode && q.data.user.is_admin && <Panel className="p-5">
            <Label>Add team member</Label>
            <form className="mt-3 flex flex-col gap-3" onSubmit={e => { e.preventDefault(); createUser.mutate(); }}>
              <input aria-label="New username" placeholder="Username" required value={name} onChange={e => setName(e.target.value)} className="rounded-xl border border-line bg-night px-3 py-2 text-ivory" />
              <input aria-label="Temporary password" type="password" placeholder="Password, 12 characters minimum" minLength={12} required value={password} onChange={e => setPassword(e.target.value)} className="rounded-xl border border-line bg-night px-3 py-2 text-ivory" />
              <button disabled={createUser.isPending} className="rounded-xl bg-amber px-4 py-2 font-semibold text-night disabled:opacity-60">Create account</button>
            </form>
            {createUser.isSuccess && <p className="mt-2 text-ok">Account created. Share a project from Repositories.</p>}
            {createUser.error && <ErrorBox error={createUser.error} />}
          </Panel>}
        </div>
      )}
    </>
  );
}
