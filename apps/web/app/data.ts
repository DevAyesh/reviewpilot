import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
const base = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
export async function get<T>(path: string, publicRoute = false): Promise<T> {
  const h = await headers();
  const response = await fetch(base + path, {
    headers: publicRoute ? {} : { cookie: h.get("cookie") ?? "" },
    cache: "no-store",
    signal: AbortSignal.timeout(6000),
  });
  if (response.status === 401) redirect("/");
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error("ReviewPilot API unavailable");
  return response.json() as Promise<T>;
}
export const money = (s: string | number) =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 4,
  }).format(Number(s));
export const stamp = (s: string) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(new Date(s)) + " UTC";
