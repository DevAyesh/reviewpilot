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

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";
let activeTransition: ViewTransition | undefined;
let pendingTheme: Theme | undefined;
let fadeTimeout: number | undefined;

function switchTheme(button: HTMLButtonElement) {
  const root = document.documentElement;
  const next = (pendingTheme ?? snapshot()) === "dark" ? "light" : "dark";
  if (activeTransition) {
    // Keep the newest input, even if someone toggles during the reveal.
    activeTransition.skipTransition();
    activeTransition = undefined;
    pendingTheme = undefined;
    root.classList.remove("theme-reveal");
    setTheme(next);
    return;
  }
  if (window.matchMedia(reducedMotionQuery).matches) {
    setTheme(next);
    return;
  }
  if (typeof document.startViewTransition !== "function") {
    root.classList.add("theme-fade");
    window.clearTimeout(fadeTimeout);
    setTheme(next);
    fadeTimeout = window.setTimeout(
      () => root.classList.remove("theme-fade"),
      260,
    );
    return;
  }
  const { left, top, width, height } = button.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + height / 2;
  const radius = Math.ceil(
    Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y),
    ),
  );
  root.style.setProperty("--theme-x", `${x}px`);
  root.style.setProperty("--theme-y", `${y}px`);
  root.style.setProperty("--theme-radius", `${radius}px`);
  root.classList.add("theme-reveal");
  const transition = document.startViewTransition(() => {
    if (activeTransition === transition) {
      pendingTheme = undefined;
      setTheme(next);
    }
  });
  activeTransition = transition;
  pendingTheme = next;
  const finish = () => {
    if (activeTransition !== transition) return;
    activeTransition = undefined;
    pendingTheme = undefined;
    root.classList.remove("theme-reveal");
  };
  void transition.ready.catch(() => {
    // Skipped snapshots still update the theme; they're not a user-facing error.
  });
  void transition.finished.then(finish, finish);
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
      onClick={(event) => switchTheme(event.currentTarget)}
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
