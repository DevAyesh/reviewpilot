import { NextResponse, type NextRequest } from "next/server";
export function middleware(request: NextRequest) {
  const headers = new Headers(request.headers);
  for (const name of ["x-forwarded-for", "forwarded", "x-real-ip"])
    headers.delete(name);
  return NextResponse.next({ request: { headers } });
}
export const config = { matcher: "/rp-api/:path*" };
