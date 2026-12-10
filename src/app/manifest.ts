import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OrthX Outreach",
    short_name: "Outreach",
    description: "LinkedIn-Outreach für OrthXBizAI",
    start_url: "/",
    display: "standalone",
    background_color: "#f8fafc",
    theme_color: "#0f3d5c",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
