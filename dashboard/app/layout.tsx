import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import Script from "next/script";
import localFont from "next/font/local";
import { THEME_COOKIE, themeBootScript } from "../lib/theme";
import "./globals.css";

// Self-hosted so the build does not depend on Google's CSS, which now includes
// font URLs the Next.js font loader cannot parse.
const display = localFont({
  variable: "--font-display",
  display: "swap",
  src: [
    { path: "../fonts/space-grotesk-500.woff2", weight: "500", style: "normal" },
    { path: "../fonts/space-grotesk-600.woff2", weight: "600", style: "normal" },
    { path: "../fonts/space-grotesk-700.woff2", weight: "700", style: "normal" },
  ],
});

const body = localFont({
  variable: "--font-body",
  display: "swap",
  src: [
    { path: "../fonts/source-sans-3-400.woff2", weight: "400", style: "normal" },
    { path: "../fonts/source-sans-3-600.woff2", weight: "600", style: "normal" },
    { path: "../fonts/source-sans-3-700.woff2", weight: "700", style: "normal" },
  ],
});

export const metadata: Metadata = {
  title: "FDC Operations",
  description: "Personal operations dashboard for FDC Event Technology",
  robots: { index: false, follow: false },
  applicationName: "FDC Tasks",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "FDC Tasks", statusBarStyle: "default" },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#0e2a5e",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const saved = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = saved === "light" || saved === "dark" ? saved : undefined;

  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning className={`${display.variable} ${body.variable}`}>
      <body>
        <Script id="fdc-theme" strategy="beforeInteractive">
          {themeBootScript}
        </Script>
        {children}
        <div className="watermark" aria-hidden="true" />
      </body>
    </html>
  );
}
