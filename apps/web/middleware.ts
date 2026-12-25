import { NextResponse, type NextRequest } from "next/server";
export function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  for (const name of ["x-forwarded-for", "forwarded", "x-real-ip"])
    headers.delete(name);
  if (request.nextUrl.pathname.startsWith("/rp-api/"))
    return NextResponse.next({ request: { headers } });
  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'self'",
    "script-src 'self' 'nonce-" +
      nonce +
      "' 'strict-dynamic'" +
      (dev ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'" + (dev ? " ws: wss:" : ""),
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join("; ");
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}
export const config = {
  matcher: "/((?!_next/static|_next/image|favicon.ico).*)",
};
