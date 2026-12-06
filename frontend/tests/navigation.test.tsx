import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NavigationSignal, TransitionLink } from "@/components/TransitionLink";

const navigation = vi.hoisted(() => ({ path: "/command", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.path, useRouter: () => ({ push: navigation.push }) }));

beforeEach(() => { vi.useFakeTimers(); navigation.path = "/command"; navigation.push.mockClear(); });
afterEach(async () => {
  await act(async () => { await vi.runAllTimersAsync(); });
  cleanup(); vi.useRealTimers(); vi.restoreAllMocks();
  Reflect.deleteProperty(document, "startViewTransition");
});

function transition() {
  let update: Promise<void> | undefined;
  let finish!: () => void;
  const finished = new Promise<void>((resolve) => { finish = resolve; });
  const skipTransition = vi.fn(() => finish());
  const start = vi.fn((callback: () => Promise<void>) => {
    update = callback();
    return { ready: Promise.reject(new DOMException("Transition timed out", "TimeoutError")), finished, skipTransition };
  });
  Object.defineProperty(document, "startViewTransition", { configurable: true, value: start });
  return { start, skipTransition, update: () => update };
}

it("resolves navigation without waiting for an animation frame and handles a rejected transition", async () => {
  const t = transition();
  const frame = vi.spyOn(window, "requestAnimationFrame");
  const view = render(<><NavigationSignal /><TransitionLink href="/insights">Insights</TransitionLink></>);
  fireEvent.click(screen.getByText("Insights"));
  navigation.path = "/insights";
  view.rerender(<><NavigationSignal /><TransitionLink href="/insights">Insights</TransitionLink></>);
  await act(async () => { await t.update(); });
  expect(navigation.push).toHaveBeenCalledWith("/insights");
  expect(frame).not.toHaveBeenCalled();
});

it("skips a slow transition while retaining navigation", async () => {
  const t = transition();
  render(<TransitionLink href="/code-map">Map</TransitionLink>);
  fireEvent.click(screen.getByText("Map"));
  await act(async () => { await vi.advanceTimersByTimeAsync(401); });
  expect(t.skipTransition).toHaveBeenCalledOnce();
  expect(navigation.push).toHaveBeenCalledOnce();
});

it("falls back when the browser cannot start a transition", () => {
  Object.defineProperty(document, "startViewTransition", { configurable: true, value: () => { throw new Error("unavailable"); } });
  render(<TransitionLink href="/replay">Replay</TransitionLink>);
  fireEvent.click(screen.getByText("Replay"));
  expect(navigation.push).toHaveBeenCalledWith("/replay");
});
