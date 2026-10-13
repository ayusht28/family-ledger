import { defineConfig } from "vite";

// Relative asset paths, because inside the Android app the page is served
// from the APK itself rather than from the root of a website.
export default defineConfig({
  base: "./",
  build: {
    outDir: "dist",
    target: "es2020",
    // Firebase alone is ~600 KB. That's fine here: the bundle ships inside the APK,
    // so it's never downloaded over the network.
    chunkSizeWarningLimit: 900,
  },
});
