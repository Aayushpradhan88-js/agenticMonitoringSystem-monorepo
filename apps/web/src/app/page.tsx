import React from "react";
import Link from "next/link";
import { SiteNavbar } from "@/components/layout/site-navbar";
import { Button } from "@/components/ui/button";
import { ArrowRight, Check } from "lucide-react";

// Single-screen landing page: navbar plus a centred hero, no scrolling sections.
export default function LandingPage() {
  return (
    <div className="bg-background flex min-h-svh flex-col font-sans">
      <SiteNavbar />

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        <section className="mx-auto max-w-4xl space-y-6 text-center">
          <h1 className="text-4xl leading-tight font-black tracking-tight text-foreground sm:text-5xl md:text-6xl">
            Reliable uptime, error and performance monitoring for critical apps.
          </h1>

          <p className="mx-auto max-w-2xl text-base leading-relaxed font-normal text-foreground sm:text-lg">
            Monitor synthetic endpoint availability, capture runtime stack traces and detect slow
            database queries before users notice.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-3">
            <Link href="/register">
              <Button className="h-10 gap-2 rounded-md bg-[#16a34a] px-5 text-sm font-bold text-white hover:bg-[#15803d]">
                <span>Start monitoring</span>
                <ArrowRight className="size-4" />
              </Button>
            </Link>
            <Link href="/dashboard">
              <Button
                variant="outline"
                className="h-10 rounded-md border-border bg-card px-5 text-sm font-bold text-foreground hover:bg-accent"
              >
                Open dashboard
              </Button>
            </Link>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 pt-8 text-xs font-bold text-foreground">
            <span className="flex items-center gap-1.5">
              <Check className="size-3.5 text-[#16a34a]" />
              1-minute probes
            </span>
            <span className="flex items-center gap-1.5">
              <Check className="size-3.5 text-[#16a34a]" />
              Zero telemetry lag
            </span>
            <span className="flex items-center gap-1.5">
              <Check className="size-3.5 text-[#16a34a]" />
              Multi-tenant architecture
            </span>
          </div>
        </section>
      </main>
    </div>
  );
}
