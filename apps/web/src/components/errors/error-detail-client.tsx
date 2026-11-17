"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ErrorGroup, TimeSeriesPoint } from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { StatCard } from "@/components/shared/stat-card";
import { MetricAreaChart } from "@/components/charts/metric-area-chart";
import { CopyButton } from "@/components/shared/copy-button";
import { Button } from "@/components/ui/button";
import { ArrowLeft, CheckCircle, EyeOff, Bug, Users, Clock, Layers } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface ErrorDetailClientProps {
  error: ErrorGroup;
  occurrencesSeries: TimeSeriesPoint[];
}

export function ErrorDetailClient({ error, occurrencesSeries }: ErrorDetailClientProps) {
  const router = useRouter();
  const [status, setStatus] = useState(error.status);

  const setErrorStatus = async (next: "resolved" | "ignored") => {
    try {
      await api("POST", `/errors/${error.id}/${next === "resolved" ? "resolve" : "ignore"}`);
      setStatus(next);
      toast.success(`Error '${error.exceptionType}' marked as ${next}`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const handleResolve = () => setErrorStatus("resolved");
  const handleIgnore = () => setErrorStatus("ignored");

  // Split stack trace lines and highlight the primary failing line (line 3 or first app line)
  const stackLines = error.stackTrace.split("\n");

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/errors">
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1 rounded-md border-border px-2.5 text-xs font-semibold text-foreground hover:bg-accent"
          >
            <ArrowLeft className="size-3.5" />
            <span>All errors</span>
          </Button>
        </Link>
      </div>

      <PageHeader
        title={error.exceptionType}
        description={error.message}
        badge={<StatusBadge status={status} variant="pill" />}
      >
        <CopyButton value={`${error.exceptionType}: ${error.message}`} label="Error" />
        <Button
          variant="outline"
          size="sm"
          onClick={handleIgnore}
          disabled={status === "ignored"}
          className="h-8 gap-1.5 rounded-md border-border text-xs font-semibold text-foreground hover:bg-accent"
        >
          <EyeOff className="size-3.5" />
          <span>Ignore</span>
        </Button>
        <Button
          size="sm"
          onClick={handleResolve}
          disabled={status === "resolved"}
          className="h-8 gap-1.5 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]"
        >
          <CheckCircle className="size-3.5" />
          <span>Resolve</span>
        </Button>
      </PageHeader>

      {/* Error metadata StatCards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <StatCard
          label="Occurrences"
          value={error.occurrences.toLocaleString()}
          description="Total exceptions captured"
          icon={<Bug className="size-4 text-foreground" />}
        />
        <StatCard
          label="Users affected"
          value={error.usersAffected}
          description="Distinct client sessions impacted"
          icon={<Users className="size-4 text-foreground" />}
        />
        <StatCard
          label="Project"
          value={error.projectName}
          description={`Environment: ${error.environment}`}
          icon={<Layers className="size-4 text-foreground" />}
        />
        <StatCard
          label="Last seen"
          value={new Date(error.lastSeenAt).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
          description={`First: ${new Date(error.firstSeenAt).toLocaleDateString([], {
            month: "short",
            day: "numeric",
          })}`}
          icon={<Clock className="size-4 text-foreground" />}
        />
      </div>

      {/* Occurrences over time chart */}
      <MetricAreaChart
        title="Occurrences over time"
        infoTooltip="Exception volume aggregated by interval."
        data={occurrencesSeries}
        height={220}
        unit="events"
        series={[
          {
            key: "occurrences",
            name: "Occurrences",
            color: "#dc2626",
            unit: "",
          },
        ]}
      />

      {/* Stack Trace block */}
      <div className="space-y-3 rounded-md border border-border bg-card p-5">
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h2 className="text-xs font-bold tracking-wider text-foreground uppercase">Stack trace</h2>
          <CopyButton value={error.stackTrace} label="Trace" />
        </div>

        <div className="overflow-x-auto rounded-md border border-border bg-card p-3 font-mono text-xs leading-relaxed text-foreground">
          {stackLines.map((line, idx) => {
            const isTargetLine = idx === 2; // failing app frame
            return (
              <div
                key={idx}
                className={`rounded-sm px-2 py-0.5 ${
                  isTargetLine ? "border-l-2 border-[#16a34a] bg-green-600/15 font-bold" : ""
                }`}
              >
                {line}
              </div>
            );
          })}
        </div>
      </div>

      {/* Request Details Table */}
      <div className="space-y-4 rounded-md border border-border bg-card p-5">
        <h2 className="border-b border-border pb-2 text-xs font-bold tracking-wider text-foreground uppercase">
          Triggering HTTP request context
        </h2>

        <div className="grid grid-cols-1 gap-4 font-mono text-xs md:grid-cols-2">
          <div>
            <span className="mb-1 block font-sans font-bold text-foreground">Method & URL</span>
            <div className="rounded-md border border-border bg-muted p-2 text-foreground">
              <span className="mr-2 font-bold text-[#16a34a]">{error.request.method}</span>
              <span>{error.request.url}</span>
            </div>
          </div>

          <div>
            <span className="mb-1 block font-sans font-bold text-foreground">User agent</span>
            <div className="truncate rounded-md border border-border bg-muted p-2 text-foreground">
              {error.request.userAgent || "Mozilla/5.0"}
            </div>
          </div>
        </div>

        <div>
          <span className="mb-2 block font-sans text-xs font-bold text-foreground">
            HTTP headers captured
          </span>
          <div className="space-y-1 rounded-md border border-border bg-muted p-3 font-mono text-xs">
            {Object.entries(error.request.headers).map(([k, v]) => (
              <div key={k} className="flex items-center gap-2">
                <span className="font-bold text-foreground">{k}:</span>
                <span className="truncate font-normal text-foreground">{v}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Occurrences Table */}
      <div className="space-y-3 rounded-md border border-border bg-card p-5">
        <h2 className="border-b border-border pb-2 text-xs font-bold tracking-wider text-foreground uppercase">
          Recent occurrence events
        </h2>

        <div className="space-y-2">
          {[
            {
              id: "evt_1",
              time: "2 minutes ago",
              release: "v2.14.0",
              user: "usr_940182",
              ip: "103.119.24.12",
            },
            {
              id: "evt_2",
              time: "7 minutes ago",
              release: "v2.14.0",
              user: "usr_839101",
              ip: "49.244.110.8",
            },
            {
              id: "evt_3",
              time: "14 minutes ago",
              release: "v2.13.9",
              user: "usr_102948",
              ip: "182.93.88.19",
            },
          ].map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between rounded-md border border-border p-2.5 text-xs transition-colors hover:bg-accent"
            >
              <div className="flex items-center gap-3">
                <span className="font-mono font-bold text-foreground">{item.id}</span>
                <span className="font-medium text-foreground">{item.time}</span>
                <span className="rounded-md border border-border bg-card px-2 py-0.5 text-[11px] font-semibold text-foreground">
                  {item.release}
                </span>
              </div>
              <div className="flex items-center gap-4 text-foreground">
                <span className="font-mono">{item.user}</span>
                <span className="font-mono">{item.ip}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
