import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "FDC Tasks",
    short_name: "FDC Tasks",
    description: "Tasks for FDC Event Technology",
    start_url: "/tasks/mine",
    scope: "/",
    display: "standalone",
    background_color: "#e7edf3",
    theme_color: "#0e2a5e",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
