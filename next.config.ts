import type { NextConfig } from "next";

// Bewusst ohne Cache Components: Das Tool zeigt immer aktuelle Daten je Nutzer,
// zwischenspeichern bringt hier keinen Vorteil.
const nextConfig: NextConfig = {
  output: "standalone",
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
