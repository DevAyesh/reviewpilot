const api = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
export default {
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
  output: "standalone",
  outputFileTracingRoot: new URL("../../", import.meta.url).pathname,
  experimental: { cpus: 2 },
  async rewrites() {
    return [{ source: "/rp-api/:path*", destination: api + "/:path*" }];
  },
};
