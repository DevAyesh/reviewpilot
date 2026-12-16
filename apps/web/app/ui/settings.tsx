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
  const res = await fetch(
    "/rp-api/api/repos/" + encodeURIComponent(id) + "/settings",
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(changes),
    },
  );
  if (!res.ok) throw new Error("Couldn’t save settings.");
}

export function Toggle({
  id,
  enabled,
  editable,
  label,
}: {
  id: string;
  enabled: boolean;
  editable: boolean;
  label: string;
}) {
  const [active, setActive] = useState(enabled);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  return (
    <div className="inline-status">
      <button
        type="button"
        className="toggle"
        aria-label={"Automatic reviews for " + label}
        aria-pressed={active}
        disabled={!editable || pending}
        onClick={async () => {
          setPending(true);
          setError("");
          try {
            await save(id, { enabled: !active });
            setActive(!active);
          } catch {
            setError("Couldn’t save.");
          } finally {
            setPending(false);
          }
        }}
      >
        <span className="status" data-state={active ? "enabled" : "disabled"}>
          {active ? "Reviews on" : "Reviews off"}
        </span>
      </button>
      <p role="status" className="meta">
        {error}
      </p>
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
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setStatus("");
    const input = new FormData(event.currentTarget);
    try {
      await save(id, {
        enabled: input.get("enabled") === "on",
        minSeverity: String(input.get("minSeverity")),
        categories: input.getAll("categories").map(String),
        language: String(input.get("language")),
        maxComments: Number(input.get("maxComments")),
        ignore: String(input.get("ignore"))
          .split("\n")
          .map((value) => value.trim())
          .filter(Boolean),
        rules: String(input.get("rules")),
      });
      setStatus("Settings saved.");
    } catch {
      setStatus("Couldn’t save settings.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="small-stack">
      {!editable && (
        <p className="muted">You have read-only access to these settings.</p>
      )}
      <fieldset className="settings-fields" disabled={!editable || pending}>
        <legend className="sr-only">Repository settings</legend>
        <label className="check settings-wide">
          <input
            type="checkbox"
            name="enabled"
            defaultChecked={initial.enabled}
          />{" "}
          Enable pull request reviews
        </label>
        <label className="field-label">
          Minimum severity
          <select
            name="minSeverity"
            className="field"
            defaultValue={initial.minSeverity}
          >
            {["info", "low", "medium", "high", "critical"].map((severity) => (
              <option key={severity}>{severity}</option>
            ))}
          </select>
        </label>
        <label className="field-label">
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
        <label className="field-label">
          Review language
          <input
            name="language"
            className="field"
            maxLength={40}
            defaultValue={initial.language}
            required
          />
        </label>
        <fieldset
          className="settings-wide categories"
          style={{ border: 0, padding: 0 }}
        >
          <legend>Categories</legend>
          {categories.map((category) => (
            <label className="check" key={category}>
              <input
                type="checkbox"
                name="categories"
                value={category}
                defaultChecked={initial.categories.includes(category)}
              />
              {category}
            </label>
          ))}
        </fieldset>
        <label className="field-label">
          Ignore globs (one per line)
          <textarea
            name="ignore"
            className="field"
            rows={3}
            defaultValue={initial.ignore.join("\n")}
          />
        </label>
        <label className="field-label">
          Review rules
          <textarea
            name="rules"
            className="field"
            rows={3}
            maxLength={1000}
            defaultValue={initial.rules}
          />
        </label>
        <div className="action-row settings-wide">
          <Button type="submit">{pending ? "Saving…" : "Save settings"}</Button>
        </div>
      </fieldset>
      <p className="meta" role="status">
        {status}
      </p>
    </form>
  );
}
