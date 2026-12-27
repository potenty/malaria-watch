import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // cacheComponents is off: pages use ISR via `export const revalidate`,
  // which that mode disallows. Data comes from the local API and is small.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
