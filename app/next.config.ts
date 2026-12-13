import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  // The app and keeper use one payment policy from the repository's shared/.
  outputFileTracingRoot: path.join(__dirname, ".."),
  serverExternalPackages: ["@coral-xyz/anchor", "@solana/web3.js", "@solana/spl-token"],
  turbopack: {
    root: path.join(__dirname, ".."),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
