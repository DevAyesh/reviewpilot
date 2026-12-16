"use client";
import { Button } from "./ui/button";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="panel">
      <h1 className="title mb-2">Couldn’t load this page</h1>
      <p className="muted mb-4">Check the API is running, then try again.</p>
      <Button onClick={reset}>Retry</Button>
    </section>
  );
}
