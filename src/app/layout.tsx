import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "OrthX Outreach",
  description: "LinkedIn-Outreach für OrthXBizAI",
  appleWebApp: { capable: true, title: "Outreach", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#0f3d5c" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className="h-full antialiased">
      <body className="min-h-full bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
