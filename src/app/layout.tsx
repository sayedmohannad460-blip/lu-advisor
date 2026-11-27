import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Arabic } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const notoArabic = Noto_Sans_Arabic({
  variable: "--font-arabic",
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "LU CS Academic Advisor",
  description:
    "Lebanese University • Faculty of Science • Branch III • Computer Science — AI academic advisor and L2/L3 registration planner. No login, zero data stored.",
  icons: { icon: "/lu-ai-logo.webp" },
};

export const viewport: Viewport = {
  themeColor: "#0F2544",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} ${notoArabic.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col overflow-x-hidden bg-gradient-to-b from-[#F4F7FB] via-[#FAF8F4] to-[#F3F5F8] text-[#0F2544]">
        {children}
      </body>
    </html>
  );
}
