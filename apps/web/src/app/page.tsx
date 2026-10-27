import React from "react";
import Link from "next/link";
import { SiteNavbar } from "@/components/layout/site-navbar";
import { Button } from "@/components/ui/button";
import { Activity, Bug, Gauge, AlertTriangle, ArrowRight, Check } from "lucide-react";

export default function LandingPage() {
  return (
    <div className="bg-background flex min-h-screen flex-col font-sans">
      <SiteNavbar />

      <main className="flex-1">
        {/* Hero Section */}
        <section className="mx-auto max-w-4xl space-y-6 px-4 py-20 text-center md:py-28">
          <div className="inline-flex items-center gap-2 rounded-md border border-[#dde5dd] bg-white px-3 py-1 text-xs font-bold text-black">
            <span className="size-2 rounded-[1px] bg-[#16a34a]" />
            <span>DP Monitor 2.0 • Digital Pathshala Internal Infrastructure</span>
          </div>

          <h1 className="text-4xl leading-tight font-black tracking-tight text-black sm:text-5xl md:text-6xl">
            Reliable uptime, error and performance monitoring for critical apps.
          </h1>

          <p className="mx-auto max-w-2xl text-base leading-relaxed font-normal text-black sm:text-lg">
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
                className="h-10 rounded-md border-[#dde5dd] bg-white px-5 text-sm font-bold text-black hover:bg-[#edf4ed]"
              >
                Open dashboard
              </Button>
            </Link>
          </div>

          {/* Quick metric pill */}
          <div className="flex items-center justify-center gap-6 pt-8 text-xs font-bold text-black">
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

        {/* What it watches section */}
        <section id="features" className="border-t border-[#dde5dd] bg-white px-4 py-16">
          <div className="mx-auto max-w-6xl space-y-10">
            <div className="mx-auto max-w-xl space-y-2 text-center">
              <h2 className="text-2xl font-extrabold tracking-tight text-black sm:text-3xl">
                What it watches
              </h2>
              <p className="text-sm leading-relaxed font-normal text-black">
                Full-spectrum observability covering uptime probes, backend APM traces and error
                escalation.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-4">
              {/* 1. Uptime checks */}
              <div className="space-y-3 rounded-md border border-[#dde5dd] bg-[#f7faf7] p-5">
                <div className="flex size-9 items-center justify-center rounded-md border border-[#dde5dd] bg-white text-[#16a34a]">
                  <Activity className="size-5" />
                </div>
                <h3 className="text-sm font-bold text-black">Uptime checks</h3>
                <p className="text-xs leading-relaxed font-normal text-black">
                  Global HTTP/HTTPS probes every 60 seconds with response status assertions, SSL
                  certificate monitoring, and payload keyword validation.
                </p>
              </div>

              {/* 2. Error tracking */}
              <div className="space-y-3 rounded-md border border-[#dde5dd] bg-[#f7faf7] p-5">
                <div className="flex size-9 items-center justify-center rounded-md border border-[#dde5dd] bg-white text-[#dc2626]">
                  <Bug className="size-5" />
                </div>
                <h3 className="text-sm font-bold text-black">Error tracking</h3>
                <p className="text-xs leading-relaxed font-normal text-black">
                  Real-time exception grouping, complete source-mapped stack traces, user impact
                  metrics, and browser/runtime diagnostics.
                </p>
              </div>

              {/* 3. Slow API & query alerts */}
              <div className="space-y-3 rounded-md border border-[#dde5dd] bg-[#f7faf7] p-5">
                <div className="flex size-9 items-center justify-center rounded-md border border-[#dde5dd] bg-white text-[#2563eb]">
                  <Gauge className="size-5" />
                </div>
                <h3 className="text-sm font-bold text-black">Slow API & query alerts</h3>
                <p className="text-xs leading-relaxed font-normal text-black">
                  Automatic percentile tracing (P50, P95, P99), latency degradation alerts, and
                  Prisma ORM slow-query instrumentation.
                </p>
              </div>

              {/* 4. Incident history */}
              <div className="space-y-3 rounded-md border border-[#dde5dd] bg-[#f7faf7] p-5">
                <div className="flex size-9 items-center justify-center rounded-md border border-[#dde5dd] bg-white text-[#d97706]">
                  <AlertTriangle className="size-5" />
                </div>
                <h3 className="text-sm font-bold text-black">Incident history</h3>
                <p className="text-xs leading-relaxed font-normal text-black">
                  Automated outage logs, timestamped resolution audit trails, and multi-channel
                  broadcast records via Telegram and email.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* How it works section */}
        <section id="how-it-works" className="bg-background border-t border-[#dde5dd] px-4 py-16">
          <div className="mx-auto max-w-5xl space-y-10">
            <div className="mx-auto max-w-xl space-y-2 text-center">
              <h2 className="text-2xl font-extrabold tracking-tight text-black sm:text-3xl">
                How it works
              </h2>
              <p className="text-sm leading-relaxed font-normal text-black">
                Start tracking infrastructure availability and errors in three plain steps.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {/* Step 1 */}
              <div className="space-y-3 rounded-md border border-[#dde5dd] bg-white p-6">
                <div className="flex size-7 items-center justify-center rounded-md bg-[#16a34a] text-xs font-bold text-white">
                  1
                </div>
                <h3 className="text-sm font-bold text-black">Add your project</h3>
                <p className="text-xs leading-relaxed font-normal text-black">
                  Create a dedicated workspace for your project, select environments (production,
                  staging, dev) and get an isolated DSN ingestion key.
                </p>
              </div>

              {/* Step 2 */}
              <div className="space-y-3 rounded-md border border-[#dde5dd] bg-white p-6">
                <div className="flex size-7 items-center justify-center rounded-md bg-[#16a34a] text-xs font-bold text-white">
                  2
                </div>
                <h3 className="text-sm font-bold text-black">Install the SDK or add a URL</h3>
                <p className="text-xs leading-relaxed font-normal text-black">
                  Enter an HTTP endpoint URL to start synthetic pinging immediately, or install our
                  3-line Node.js middleware for deep APM tracing.
                </p>
              </div>

              {/* Step 3 */}
              <div className="space-y-3 rounded-md border border-[#dde5dd] bg-white p-6">
                <div className="flex size-7 items-center justify-center rounded-md bg-[#16a34a] text-xs font-bold text-white">
                  3
                </div>
                <h3 className="text-sm font-bold text-black">Get alerted</h3>
                <p className="text-xs leading-relaxed font-normal text-black">
                  Receive instant Telegram notifications or email alerts whenever a probe fails or
                  response times breach configured thresholds.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Pricing section */}
        <section id="pricing" className="border-t border-[#dde5dd] bg-white px-4 py-16">
          <div className="mx-auto max-w-6xl space-y-10">
            <div className="mx-auto max-w-xl space-y-2 text-center">
              <h2 className="text-2xl font-extrabold tracking-tight text-black sm:text-3xl">
                Simple, transparent pricing
              </h2>
              <p className="text-sm leading-relaxed font-normal text-black">
                Predictable plans for internal tools and client production workloads.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
              {/* Free Plan */}
              <div className="flex flex-col justify-between space-y-6 rounded-md border border-[#dde5dd] bg-white p-6">
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-bold text-black">Free</h3>
                    <p className="mt-1 text-xs font-normal text-black">
                      For hobbyists and dev prototypes.
                    </p>
                  </div>
                  <div className="text-3xl font-black text-black">
                    $0
                    <span className="text-xs font-medium text-black"> / month</span>
                  </div>
                  <ul className="space-y-2.5 border-t border-[#dde5dd] pt-2 text-xs font-medium text-black">
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>Up to 5 uptime monitors</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>5-minute probe frequency</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>Email alerts</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>7-day telemetry retention</span>
                    </li>
                  </ul>
                </div>
                <Link href="/register">
                  <Button
                    variant="outline"
                    className="h-8 w-full rounded-md border-[#dde5dd] text-xs font-bold text-black hover:bg-[#edf4ed]"
                  >
                    Get started
                  </Button>
                </Link>
              </div>

              {/* Team Plan (Highlighted) */}
              <div className="relative flex flex-col justify-between space-y-6 rounded-md border-2 border-[#16a34a] bg-white p-6">
                <div className="absolute -top-3 right-4 rounded-md bg-[#16a34a] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white uppercase">
                  Most popular
                </div>
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-bold text-black">Team</h3>
                    <p className="mt-1 text-xs font-normal text-black">
                      For growing client services and production APIs.
                    </p>
                  </div>
                  <div className="text-3xl font-black text-black">
                    $49
                    <span className="text-xs font-medium text-black"> / month</span>
                  </div>
                  <ul className="space-y-2.5 border-t border-[#dde5dd] pt-2 text-xs font-medium text-black">
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>50 synthetic monitors</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>1-minute check intervals</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>Telegram & email alerts</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>Prisma slow-query APM tracing</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>30-day metrics retention</span>
                    </li>
                  </ul>
                </div>
                <Link href="/register">
                  <Button className="h-8 w-full rounded-md bg-[#16a34a] text-xs font-bold text-white hover:bg-[#15803d]">
                    Start Team trial
                  </Button>
                </Link>
              </div>

              {/* Business Plan */}
              <div className="flex flex-col justify-between space-y-6 rounded-md border border-[#dde5dd] bg-white p-6">
                <div className="space-y-4">
                  <div>
                    <h3 className="text-base font-bold text-black">Business</h3>
                    <p className="mt-1 text-xs font-normal text-black">
                      For mission-critical multi-project clusters.
                    </p>
                  </div>
                  <div className="text-3xl font-black text-black">
                    $149
                    <span className="text-xs font-medium text-black"> / month</span>
                  </div>
                  <ul className="space-y-2.5 border-t border-[#dde5dd] pt-2 text-xs font-medium text-black">
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>Unlimited monitors & projects</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>30-second multi-region checks</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>SMS, Telegram, Slack & Webhooks</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>Full exception stack trace tracing</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check className="size-3.5 text-[#16a34a]" />
                      <span>1-year data retention & SLA guarantee</span>
                    </li>
                  </ul>
                </div>
                <Link href="/register">
                  <Button
                    variant="outline"
                    className="h-8 w-full rounded-md border-[#dde5dd] text-xs font-bold text-black hover:bg-[#edf4ed]"
                  >
                    Contact sales
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[#dde5dd] bg-[#f7faf7] px-4 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-xs font-medium text-black sm:flex-row">
          <div className="flex items-center gap-2">
            <div className="flex size-5 items-center justify-center rounded-md bg-[#16a34a] text-white">
              <Activity className="size-3" />
            </div>
            <span className="font-bold">DP Monitor</span>
            <span>• Digital Pathshala Internal Systems</span>
          </div>
          <div className="flex items-center gap-6">
            <Link href="/#features" className="hover:underline">
              Features
            </Link>
            <Link href="/#how-it-works" className="hover:underline">
              How it works
            </Link>
            <Link href="/#pricing" className="hover:underline">
              Pricing
            </Link>
            <Link href="/dashboard" className="font-bold text-[#16a34a] hover:underline">
              Dashboard
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
