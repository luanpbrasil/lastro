// Vite builds the page into static assets and, through Cloudflare's plugin, the Worker that serves them.
// `vite dev` runs the Worker in workerd with the same bindings as production (local D1, real Workers AI).
import { execSync } from "node:child_process";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

/** The commit being built, for GET /api/version: LASTRO_COMMIT if set, else git's short hash, else "dev". */
function commit(): string {
  if (process.env.LASTRO_COMMIT) return process.env.LASTRO_COMMIT;
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim() || "dev";
  } catch {
    return "dev";
  }
}

export default defineConfig({
  plugins: [cloudflare()],
  // Declared in src/worker/env.d.ts.
  define: {
    __LASTRO_COMMIT__: JSON.stringify(commit()),
    __LASTRO_BUILT_AT__: JSON.stringify(new Date().toISOString()),
  },
  server: { port: 8788 },
  preview: { port: 8788 },
  build: { target: "es2022" },
  environments: {
    // The app at /, the landing page at /about and the privacy policy at /privacy (Cloudflare serves about.html and
    // privacy.html there).
    client: { build: { rolldownOptions: { input: { app: "index.html", about: "about.html", privacy: "privacy.html" } } } },
  },
});
