import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStoredFlag } from "./use-stored-flag";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("useStoredFlag", () => {
  it("is off until turned on, then stays on for the next component", () => {
    const first = renderHook(() => useStoredFlag("test:remembered"));
    expect(first.result.current[0]).toBe(false);
    act(() => first.result.current[1](true));
    expect(first.result.current[0]).toBe(true);
    expect(renderHook(() => useStoredFlag("test:remembered")).result.current[0]).toBe(true);
    act(() => first.result.current[1](false));
    expect(first.result.current[0]).toBe(false);
  });

  it("keeps every component using the flag in step", () => {
    const a = renderHook(() => useStoredFlag("test:shared"));
    const b = renderHook(() => useStoredFlag("test:shared"));
    act(() => a.result.current[1](true));
    expect(b.result.current[0]).toBe(true);
  });

  it("still switches when storage is blocked, for as long as the page is open", () => {
    const blocked = () => {
      throw new DOMException("blocked", "SecurityError");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    const { result } = renderHook(() => useStoredFlag("test:blocked"));
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
  });
});
