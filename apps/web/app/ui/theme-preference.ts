export const themeStorageKey = "reviewpilot.theme";
export type Theme = "light" | "dark";

export function parseTheme(value: string | null | undefined): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

export function resolveTheme(
  value: string | null | undefined,
  prefersDark: boolean,
): Theme {
  return parseTheme(value) ?? (prefersDark ? "dark" : "light");
}

// Apply the initial value before the body renders. The component owns updates
// after hydration. The key is a fixed application constant, not user input.
export const themeBootScript =
  "(function(){var t;try{t=localStorage.getItem(" +
  JSON.stringify(themeStorageKey) +
  ");}catch(_){}document.documentElement.dataset.theme=t==='light'||t==='dark'?t:window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';})();";
