const api = process.env.API_INTERNAL_URL ?? "http://localhost:4000";
export default {
  output: "standalone",
  outputFileTracingRoot: new URL("../../", import.meta.url).pathname,
  experimental: { cpus: 2 },
  async rewrites() {
    return [{ source: "/rp-api/:path*", destination: api + "/:path*" }];
  },
};
