import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CodeLines } from "@/components/CodeLines";
import { Wordmark } from "@/components/Logo";
import { TopNav } from "@/components/TopNav";
import { DemoBadge, Empty, ErrorBox, StatusChip } from "@/components/ui/kit";
import { api, ApiError } from "@/lib/api";
import { parseRepoUrl } from "@/lib/repoUrl";

afterEach(() => vi.restoreAllMocks());

describe("repository links", () => {
  it("accepts the ways people paste a repository link", () => {
    const want = { url: "https://github.com/owner/my.project", branch: null, name: "my.project" };
    for (const s of ["https://github.com/owner/my.project", "github.com/owner/my.project/", " https://www.github.com/owner/my.project.git "]) expect(parseRepoUrl(s)).toEqual(want);
    expect(parseRepoUrl("https://github.com/owner/my.project/tree/feature/x")).toEqual({ ...want, branch: "feature/x" });
  });
  it("rejects anything that is not a repository", () => {
    for (const s of ["", "hello", "https://github.com/owner", "https://example.com/a/b", "https://github.com/a/b/issues"]) expect(parseRepoUrl(s)).toBeNull();
  });
});

describe("UI kit", () => {
  it("labels statuses in words, not colour alone", () => {
    render(<><StatusChip status="certified" /><StatusChip status="failed" /><StatusChip status="running" /></>);
    expect(screen.getByText("Certified")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
    expect(screen.getByText("Running")).toBeInTheDocument();
  });

  it("shows errors as alerts", () => {
    render(<ErrorBox error={new Error("Backend unreachable")} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Backend unreachable");
  });

  it("renders empty states with an action", () => {
    render(<Empty title="Nothing here" action={<button>Load demo</button>}>Explain</Empty>);
    expect(screen.getByText("Nothing here")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Load demo" })).toBeInTheDocument();
  });

  it("marks fixture results clearly", () => {
    render(<DemoBadge />);
    expect(screen.getByText(/not an AI model/)).toBeInTheDocument();
  });

  it("renders the wordmark accessibly", () => {
    render(<Wordmark />);
    expect(screen.getByLabelText("Breadcrumb")).toBeInTheDocument();
  });

  it("colours diff lines", () => {
    const { container } = render(<CodeLines diff code={"--- a/x\n+++ b/x\n+added\n-removed\n context"} />);
    expect(container.querySelector(".text-ok")?.textContent).toBe("+added");
    expect(container.querySelector(".text-bad")?.textContent).toBe("-removed");
  });
});

describe("navigation", () => {
  it("marks the current page", () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify([]), { headers: { "content-type": "application/json" } }));
    render(<QueryClientProvider client={new QueryClient()}><TopNav /></QueryClientProvider>);
    expect(screen.getByRole("link", { name: /Command Center/ })).toHaveAttribute("aria-current", "page");
    for (const name of ["Code Map", "Task Lab", "Evaluations", "Agent Replay", "Insights"]) expect(screen.getByRole("link", { name: new RegExp(name) })).toBeInTheDocument();
  });
});

describe("api client", () => {
  it("sends the bearer token and parses JSON", async () => {
    const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ ok: 1 }), { headers: { "content-type": "application/json" } }));
    await expect(api("/health")).resolves.toEqual({ ok: 1 });
    const init = spy.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer /);
  });

  it("surfaces API error details", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ detail: "Only certified tasks can be evaluated." }), { status: 409, headers: { "content-type": "application/json" } }));
    await expect(api("/evaluations")).rejects.toMatchObject({ status: 409, message: "Only certified tasks can be evaluated." });
  });

  it("explains when the backend is down", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const err = (await api("/repos").catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toMatch(/Can't reach the Breadcrumb API/);
  });
});
