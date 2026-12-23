import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  worker: { format: "es" },
  build: { target: "es2023", chunkSizeWarningLimit: 2000 },
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        // Its own identity, so that it isn't confused with other apps on the same host name.
        id: "/mirador-offline-map-test",
        name: "Offline map test",
        short_name: "Map test",
        description: "A test of offline maps for Mirador.",
        theme_color: "#ffffff",
        background_color: "#e8eef0",
        display: "standalone",
        start_url: ".",
        scope: ".",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{html,js,mjs,css,png,json,pack,gpx,webmanifest}"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // The map files are downloaded into the app's own storage, never through this cache.
        navigateFallbackDenylist: [/^\/maps\//],
      },
    }),
  ],
});
