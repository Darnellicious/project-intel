import { configDefaults, defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    pool: "forks",
    testTimeout: 30_000,
    include: ["tests/**/*.test.ts"],
    restoreMocks: true,
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      "**/{src,server,shared,scripts}/**/*.{ts,tsx,mjs,py}",
      "**/plugin/**",
      "**/.mcp.json",
      "**/skills/**",
      "**/REFRESH.md",
      "**/README.md",
      "**/LICENSE",
    ],
  },
});
