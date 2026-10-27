import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "sonner";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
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
      className={`${geistSans.variable} ${geistMono.variable} h-full font-sans antialiased`}
    >
      <body className="bg-background flex min-h-full flex-col font-sans text-black">
        <TooltipProvider>
          {children}
          <Toaster
            position="top-right"
            toastOptions={{
              className:
                "font-sans text-black border border-[#dde5dd] bg-white rounded-md shadow-none",
            }}
          />
        </TooltipProvider>
      </body>
    </html>
  );
}
