import type { NextConfig } from "next";

const backend = new URL(process.env.SAMVAD_API_URL || "http://127.0.0.1:8000");
if (process.env.VERCEL && (!process.env.SAMVAD_API_URL || backend.protocol !== "https:")) {
  throw new Error("Set SAMVAD_API_URL to the HTTPS API origin before deploying.");
}
const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
    ] }];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: new URL("/api/:path*", backend).href }];
  },
};

export default config;
