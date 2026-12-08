import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

// The client is a plain SPA. extension.mjs serves dist/ and the /api routes,
// so there is no dev server here: `npm run dev` is a watch build and you
// reload the canvas to see changes.
export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    manifest: true,
  },
});
