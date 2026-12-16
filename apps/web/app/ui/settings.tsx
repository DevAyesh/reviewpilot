"use client";
import { useState, type FormEvent } from "react";
import { Button } from "./button";
const categories = [
  "bug",
  "security",
  "performance",
  "error-handling",
  "readability",
  "testing",
  "best-practice",
];
export type Values = {
  enabled: boolean;
  minSeverity: string;
  categories: string[];
  maxComments: number;
  ignore: string[];
  rules: string;
  language: string;
};
async function save(id: string, changes: Partial<Values>) {
  const res = await fetch("/rp-api/api/repos/" + id + "/settings", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(changes),
  });
  if (!res.ok) throw new Error("Couldn’t save settings.");
}
export function Toggle({
  id,
  enabled,
  editable,
}: {
  id: string;
  enabled: boolean;
  editable: boolean;
}) {
  const [active, set] = useState(enabled),
    [pending, busy] = useState(false),
    [error, setError] = useState("");
  return (
    <div>
      <button
        type="button"
        aria-pressed={active}
        className="pill disabled:opacity-65"
        disabled={!editable || pending}
        onClick={async () => {
          busy(true);
          setError("");
          try {
            await save(id, { enabled: !active });
            set(!active);
          } catch {
            setError("Couldn’t save.");
          } finally {
            busy(false);
          }
        }}
      >
        {active ? "Reviews on" : "Reviews off"}
      </button>
      <span className="ml-2 text-xs" role="status">
        {error}
      </span>
    </div>
  );
}
export function SettingsForm({
  id,
  initial,
  editable,
}: {
  id: string;
  initial: Values;
  editable: boolean;
}) {
  const [status, setStatus] = useState(""),
    [pending, busy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    busy(true);
    setStatus("");
    const f = new FormData(e.currentTarget);
    try {
      await save(id, {
        enabled: f.get("enabled") === "on",
        minSeverity: String(f.get("minSeverity")),
        categories: f.getAll("categories").map(String),
        language: String(f.get("language")),
        maxComments: Number(f.get("maxComments")),
        ignore: String(f.get("ignore"))
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        rules: String(f.get("rules")),
      });
      setStatus("Settings saved.");
    } catch {
      setStatus("Couldn’t save settings.");
    } finally {
      busy(false);
    }
  }
  return (
    <form onSubmit={submit}>
      <fieldset
        disabled={!editable || pending}
        className="grid gap-4 sm:grid-cols-2"
      >
        <legend className="sr-only">Repository settings</legend>
        <label className="flex items-center gap-2 sm:col-span-2">
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={initial.enabled}
          />{" "}
          Enable pull request reviews
        </label>
        <label className="space-y-1 text-sm font-medium">
          Minimum severity
          <select
            name="minSeverity"
            className="field"
            defaultValue={initial.minSeverity}
          >
            {["info", "low", "medium", "high", "critical"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium">
          Maximum comments
          <input
            type="number"
            name="maxComments"
            className="field"
            min={0}
            max={50}
            defaultValue={initial.maxComments}
            required
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          Review language
          <input
            name="language"
            className="field"
            maxLength={40}
            defaultValue={initial.language}
            required
          />
        </label>
        <div className="sm:col-span-2">
          <p className="mb-2 text-sm font-medium">Categories</p>
          <div className="flex flex-wrap gap-3">
            {categories.map((c) => (
              <label key={c} className="flex gap-2 text-sm">
                <input
                  name="categories"
                  type="checkbox"
                  value={c}
                  defaultChecked={initial.categories.includes(c)}
                />{" "}
                {c}
              </label>
            ))}
          </div>
        </div>
        <label className="space-y-1 text-sm font-medium">
          Ignore globs (one per line)
          <textarea
            name="ignore"
            className="field"
            rows={3}
            defaultValue={initial.ignore.join("\n")}
          />
        </label>
        <label className="space-y-1 text-sm font-medium">
          Review rules
          <textarea
            name="rules"
            className="field"
            rows={3}
            maxLength={1000}
            defaultValue={initial.rules}
          />
        </label>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit">Save settings</Button>
          <span role="status" className="text-sm">
            {status}
          </span>
        </div>
      </fieldset>
    </form>
  );
}
