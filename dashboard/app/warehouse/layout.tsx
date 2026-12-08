import type { Metadata, Viewport } from "next";
import "./warehouse.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Warehouse · FDC Event Technology",
  description: "Phone warehouse jobs and RFID transition for FDC Event Technology",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0e2a5e",
};

export default function WarehouseLayout({ children }: { children: React.ReactNode }) {
  return children;
}
