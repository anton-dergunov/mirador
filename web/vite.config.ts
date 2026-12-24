import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const icon = (n: number, purpose = "any") => ({ src: `/icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose });

export default defineConfig({
  define: { __VERSION__: JSON.stringify(process.env.MIRADOR_VERSION || "dev") },
  build: { target: "es2023", chunkSizeWarningLimit: 700 },
  server: { proxy: { "/api": "http://127.0.0.1:8765" } },
  plugins: [react(), VitePWA({
    registerType: "prompt", // a new version waits for a tap
    injectRegister: false,
    manifest: {
      id: "/", name: "Mirador", short_name: "Mirador", description: "My places, trails and trips.", start_url: "/", scope: "/", display: "standalone",
      background_color: "#f7f3ea", theme_color: "#f7f3ea", icons: [icon(192), icon(512), icon(512, "maskable")],
    },
    workbox: { globPatterns: ["**/*.{html,js,css,svg,png,woff2,webmanifest}"], navigateFallbackDenylist: [/^\/api\//, /^\/health/], cleanupOutdatedCaches: true },
  })],
});
