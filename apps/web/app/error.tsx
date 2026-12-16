"use client";
import { Button } from "./ui/button";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="panel panel-body small-stack">
      <h1>Couldn’t load this page</h1>
      <p className="muted">
        Check that the ReviewPilot API is reachable, then try again.
      </p>
      <div>
        <Button onClick={reset}>Retry</Button>
      </div>
    </section>
  );
}
