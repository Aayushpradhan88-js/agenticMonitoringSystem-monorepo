import type { Metadata } from "next";
import localFont from "next/font/local";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";
import { themeInitScript } from "@/components/theme/theme-toggle";
import "./globals.css";

// Satoshi (Fontshare, free licence) is self-hosted so it never depends on a CDN at runtime.
// It has no 600 weight; font-semibold renders with the nearest available weight.
const satoshi = localFont({
  variable: "--font-satoshi",
  display: "swap",
  src: [
    { path: "../fonts/Satoshi-Regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/Satoshi-Medium.woff2", weight: "500", style: "normal" },
    { path: "../fonts/Satoshi-Bold.woff2", weight: "700", style: "normal" },
    { path: "../fonts/Satoshi-Black.woff2", weight: "900", style: "normal" },
  ],
});

export const metadata: Metadata = {
  title: "DP Monitor - Uptime, Error & Performance Monitoring",
  description:
    "Enterprise uptime, error and performance monitoring platform for Digital Pathshala and client systems.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${satoshi.variable} h-full font-sans antialiased`}
    >
      <head>
        {/* Applies the saved theme before paint (adds the "dark" class). */}
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="bg-background text-foreground flex min-h-full flex-col font-sans">
        <TooltipProvider>
          {children}
          <Toaster
            position="top-right"
            toastOptions={{
              className:
                "font-sans text-foreground border border-border bg-card rounded-md shadow-none",
            }}
          />
        </TooltipProvider>
      </body>
    </html>
  );
}
