import type { Metadata, Viewport } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "OrthX Outreach",
  description: "LinkedIn-Outreach für OrthXBizAI",
  appleWebApp: { capable: true, title: "Outreach", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#0e3550" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="de" className="h-full antialiased">
      <body className="min-h-full bg-canvas text-slate-800">{children}</body>
    </html>
  );
}
