import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const icon = (n: number, purpose = "any") => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose });

// A worker obeys the security policy that came with its own file, and devices keep that file for good. So its name carries a
// checksum of the policy: when that changes, every device fetches the worker again, and with it the pages that name it (D63).
const policy = createHash("sha256").update(readFileSync(new URL("../src/mirador/policy.txt", import.meta.url), "utf8").trim().split("\n").join("; ")).digest("hex").slice(0, 8);

export default defineConfig({
  define: { __VERSION__: JSON.stringify(process.env.MIRADOR_VERSION || "dev") },
  build: { target: "es2023", chunkSizeWarningLimit: 700 },
  worker: { rolldownOptions: { output: { entryFileNames: `assets/[name]-[hash]-${policy}.js` } } },
  server: { proxy: { "/api": "http://127.0.0.1:8765" } },
  plugins: [react(), VitePWA({
    registerType: "prompt", // a new version waits for a tap
    injectRegister: false,
    manifest: {
      id: "/", name: "Mirador", short_name: "Mirador", description: "My places, trails and trips.", start_url: "/", scope: "/", display: "standalone",
      background_color: "#f7f3ea", theme_color: "#f7f3ea", icons: [icon(192), icon(512), icon(512, "maskable")],
      // Mirador in Android's share menu. iPhone and iPad don't offer this to web apps.
      share_target: { action: "/share", method: "GET", params: { title: "title", text: "text", url: "url" } },
    },
    workbox: { globPatterns: ["**/*.{html,js,css,svg,png,woff2,webmanifest}", "assets/countries-*.json"], maximumFileSizeToCacheInBytes: 4 * 1024 * 1024, // the borders are 2.3 MB
      navigateFallbackDenylist: [/^\/api\//, /^\/health/], cleanupOutdatedCaches: true,
      // The app keeps every picture in this cache (src/offline/pictures.ts). An address never changes its meaning.
      runtimeCaching: [{ urlPattern: ({ url, sameOrigin }) => sameOrigin && /^\/api\/files\/[0-9a-f]+\/view$/.test(url.pathname), handler: "CacheFirst", options: { cacheName: "views", cacheableResponse: { statuses: [200] }, matchOptions: { ignoreVary: true } } }] },
  })],
});
