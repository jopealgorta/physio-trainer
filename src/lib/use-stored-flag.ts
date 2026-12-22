"use client";

import { useCallback, useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
/** Values storage refused to keep (private windows, blocked site data): they last with the page. */
const unsaved = new Map<string, boolean>();

function read(key: string): boolean {
  const kept = unsaved.get(key);
  if (kept !== undefined) return kept;
  try {
    return localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
}

function write(key: string, on: boolean) {
  try {
    if (on) localStorage.setItem(key, "on");
    else localStorage.removeItem(key);
    unsaved.delete(key);
  } catch {
    unsaved.set(key, on);
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Changed in another tab.
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/**
 * An on/off choice remembered on this device (localStorage), off at first. Reads as off on the
 * server and during hydration, so the first client render matches the server's HTML.
 */
export function useStoredFlag(key: string): [on: boolean, set: (on: boolean) => void] {
  const on = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => false,
  );
  const set = useCallback((next: boolean) => write(key, next), [key]);
  return [on, set];
}
