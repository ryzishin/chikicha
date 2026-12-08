import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Chikicha — Card Game",
  description:
    "A strategic shedding card game: poker combinations, the Baklay bridge, instant wins with the lone 2 and Four-of-a-kind Specials. Play vs AI, over a WLAN hotspot with no internet, or in online rooms.",
  applicationName: "Chikicha",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Chikicha",
  },
  icons: {
    icon: "/chikicha-icon.svg",
    apple: "/chikicha-icon.svg",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b3d2e",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased bg-[#0b3d2e] text-emerald-50">{children}</body>
    </html>
  );
}
