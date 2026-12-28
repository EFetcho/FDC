import type { Metadata } from "next";
import "./cables.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Cable packages · FDC Event Technology",
  description: "Per-room cable packages for confirmed FDC shows",
  robots: { index: false, follow: false },
};

export default function CablesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
