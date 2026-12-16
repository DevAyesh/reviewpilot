"use client";

import { useSyncExternalStore } from "react";
import {
  parseTheme,
  resolveTheme,
  themeStorageKey,
  type Theme,
} from "./theme-preference";

const darkQuery = "(prefers-color-scheme: dark)";
const themeChangeEvent = "reviewpilot:theme-change";
let sessionOverride: Theme | null = null;

function readStoredTheme(): Theme | null {
  try {
    return parseTheme(window.localStorage.getItem(themeStorageKey));
  } catch {
    return null;
  }
}

function snapshot(): Theme {
  return (
    parseTheme(document.documentElement.dataset.theme) ??
    resolveTheme(readStoredTheme(), window.matchMedia(darkQuery).matches)
  );
}

function serverSnapshot(): Theme {
  return "light";
}

function subscribe(notify: () => void) {
  const media = window.matchMedia(darkQuery);
  const applyPreferredTheme = () => {
    document.documentElement.dataset.theme = resolveTheme(
      sessionOverride ?? readStoredTheme(),
      media.matches,
    );
    notify();
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === themeStorageKey || event.key === null) {
      sessionOverride = null;
      applyPreferredTheme();
    }
  };
  media.addEventListener("change", applyPreferredTheme);
  window.addEventListener("storage", onStorage);
  window.addEventListener(themeChangeEvent, notify);
  return () => {
    media.removeEventListener("change", applyPreferredTheme);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(themeChangeEvent, notify);
  };
}

function setTheme(value: Theme) {
  sessionOverride = value;
  document.documentElement.dataset.theme = value;
  try {
    window.localStorage.setItem(themeStorageKey, value);
  } catch {
    // A blocked store still permits switching themes for the current document.
  }
  window.dispatchEvent(new Event(themeChangeEvent));
}

export function ThemeSwitch() {
  const dark =
    useSyncExternalStore(subscribe, snapshot, serverSnapshot) === "dark";
  return (
    <button
      type="button"
      className="theme-switch"
      role="switch"
      aria-label="Dark mode"
      aria-checked={dark}
      title={dark ? "Switch to light mode" : "Switch to dark mode"}
      onClick={() => setTheme(snapshot() === "dark" ? "light" : "dark")}
    >
      <span className="theme-track" aria-hidden="true">
        <span className="theme-thumb">
          <svg
            className="theme-icon theme-sun"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          >
            <circle cx="10" cy="10" r="3" />
            <path d="M10 2.5v2m0 11v2m-7.5-7.5h2m11 0h2M4.7 4.7l1.4 1.4m7.8 7.8 1.4 1.4m0-10.6-1.4 1.4m-7.8 7.8-1.4 1.4" />
          </svg>
          <svg
            className="theme-icon theme-moon"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M16.7 12.3a6.9 6.9 0 0 1-9-9 6.9 6.9 0 1 0 9 9Z" />
          </svg>
        </span>
      </span>
    </button>
  );
}
