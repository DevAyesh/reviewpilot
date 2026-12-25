import type { ReactNode } from "react";
import Link from "next/link";
import { headers } from "next/headers";
import "./globals.css";
import { ThemeSwitch } from "./ui/theme-switch";
import { themeBootScript } from "./ui/theme-preference";

export const metadata = {
  title: "ReviewPilot",
  description: "Actionable code reviews for GitHub pull requests.",
};

export default async function Layout({ children }: { children: ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: themeBootScript }}
        />
      </head>
      <body>
        <a href="#main" className="skip">
          Skip to content
        </a>
        <header className="app-header">
          <div className="wrap">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden="true">
                <svg
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.45"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="5" cy="4" r="1.5" />
                  <circle cx="5" cy="16" r="1.5" />
                  <circle cx="15" cy="4" r="1.5" />
                  <path d="M5 5.5v9M15 5.5v2a3 3 0 0 1-3 3H5" />
                </svg>
              </span>
              ReviewPilot
            </Link>
            <nav aria-label="Main" className="app-nav">
              <Link href="/dashboard" className="nav-link">
                Dashboard
              </Link>
              <ThemeSwitch />
            </nav>
          </div>
        </header>
        <main id="main" className="wrap app-main">
          {children}
        </main>
      </body>
    </html>
  );
}
