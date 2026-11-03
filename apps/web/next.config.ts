import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The Docker image sets NEXT_OUTPUT=standalone to get a self-contained server.js.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  cacheComponents: true,
  // The browser talks to the Go API through this app, so the session cookie is first-party.
  // OTLP and heartbeat paths are forwarded too, so apps can use the dashboard URL as their endpoint
  // (in production Caddy routes these before they reach Next.js).
  async rewrites() {
    const api = process.env.API_URL ?? "http://localhost:8080";
    return ["/api/v1", "/otlp", "/hb"].map((prefix) => ({
      source: `${prefix}/:path*`,
      destination: `${api}${prefix}/:path*`,
    }));
  },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
