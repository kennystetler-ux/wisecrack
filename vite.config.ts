import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Three pages: the phone controller (/), the TV screen (/tv) and the prompt admin (/admin).
export default defineConfig({
  root: "web",
  plugins: [react()],
  build: {
    outDir: resolve(__dirname, "dist"),
    emptyOutDir: true,
    // Old iPhones and Androids still in the family drawer.
    target: ["es2019", "safari13", "chrome80"],
    cssTarget: ["safari13", "chrome80"],
    rollupOptions: {
      input: {
        index: resolve(__dirname, "web/index.html"),
        tv: resolve(__dirname, "web/tv.html"),
        admin: resolve(__dirname, "web/admin.html"),
        // The stage players' sign-up link: the same phone app, in "player" mode.
        stageplayers: resolve(__dirname, "web/stageplayers.html"),
      },
    },
  },
});
