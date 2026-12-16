import type { ReactNode } from "react";
import Link from "next/link";
import "./globals.css";
export const metadata = {
  title: "ReviewPilot",
  description: "Actionable code reviews for GitHub pull requests.",
};
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-white focus:px-4 focus:py-2 focus:text-black"
        >
          Skip to content
        </a>
        <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="wrap flex min-h-16 items-center justify-between gap-4">
            <Link
              href="/"
              className="flex items-center gap-2 font-bold tracking-tight"
            >
              <span
                aria-hidden
                className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-700 text-white"
              >
                R
              </span>{" "}
              ReviewPilot
            </Link>
            <Link href="/dashboard" className="quiet-link text-sm">
              Dashboard
            </Link>
          </div>
        </header>
        <main id="main" className="wrap py-10 sm:py-14">
          {children}
        </main>
      </body>
    </html>
  );
}
