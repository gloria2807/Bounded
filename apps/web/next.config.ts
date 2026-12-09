import type { NextConfig } from "next";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const config: NextConfig = {
  transpilePackages: ["@bounded/shared", "@bounded/agent"],
  serverExternalPackages: ["@anthropic-ai/sdk"],
  outputFileTracingRoot: root,
  turbopack: {
    root,
    resolveAlias: {
      "@x402/svm/exact/client": "./lib/optional-stub.js",
      "@x402/svm": "./lib/optional-stub.js",
    },
  },
  env: { BOUNDED_ROOT: process.env.BOUNDED_ROOT ?? root },
  async redirects() {
    return [{ source: "/demo", destination: "/cycle", permanent: false }];
  },
};
export default config;
