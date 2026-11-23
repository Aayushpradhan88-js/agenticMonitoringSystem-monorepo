"use client";

import React from "react";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { MetricAreaChart } from "@/components/charts/metric-area-chart";
import { MonitorsTable } from "@/components/tables/monitors-table";
import { IncidentsTable } from "@/components/tables/incidents-table";
import { Project, Monitor, Incident, TimeSeriesPoint } from "@/types";
import { Activity, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import { toast } from "sonner";

interface DashboardOverviewClientProps {
  projects: Project[];
  monitors: Monitor[];
  incidents: Incident[];
  timeSeries: TimeSeriesPoint[];
  emptySeries: TimeSeriesPoint[];
  stats: {
    totalMonitors: number;
    upMonitors: number;
    downMonitors: number;
    slowMonitors: number;
    pausedMonitors: number;
    openIncidents: number;
  };
  selectedProject: string;
}

export function DashboardOverviewClient({
  projects,
  monitors,
  incidents,
  timeSeries,
  emptySeries,
  stats,
  selectedProject,
}: DashboardOverviewClientProps) {
  const currentProjectName =
    selectedProject === "all"
      ? "All projects"
      : projects.find((p) => p.id === selectedProject)?.name || "Project";

  const projectOptions = projects.map((p) => ({
    label: p.name,
    value: p.name,
  }));

  const hasOutage = stats.downMonitors > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Infrastructure Overview"
        description={`Real-time telemetry, probes and incident monitoring for ${currentProjectName}.`}
      />

      {/* Top card: Outage timeline strip and status legend */}
      <div className="border-border bg-card rounded-md border p-4">
        <div className="border-border flex flex-col justify-between gap-3 border-b pb-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            {hasOutage ? (
              <AlertTriangle className="size-4 text-[#dc2626]" />
            ) : (
              <CheckCircle2 className="size-4 text-[#16a34a]" />
            )}
            <h2 className="text-foreground text-sm font-bold">
              {hasOutage
                ? `${stats.downMonitors} active service outage detected`
                : "No outages occurred in the last 24 hours"}
            </h2>
          </div>

          {/* Legend: Down, Slow, Up, Paused */}
          <div className="text-foreground flex flex-wrap items-center gap-4 text-xs font-semibold">
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-[1px] bg-[#dc2626]" />
              <span>Down</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-[1px] bg-[#d97706]" />
              <span>Slow</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-[1px] bg-[#16a34a]" />
              <span>Up</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2 rounded-[1px] bg-neutral-500" />
              <span>Paused</span>
            </div>
          </div>
        </div>

        {/* Outage timeline strip */}
        <div className="mt-3.5 space-y-1.5">
          <div className="border-border bg-muted flex h-5 w-full items-center gap-[2px] rounded-sm border p-[2px]">
            {Array.from({ length: 48 }).map((_, i) => {
              const isRecent = i >= 46;
              const isDown = hasOutage && isRecent;
              const isSlow = !isDown && stats.slowMonitors > 0 && isRecent;
              return (
                <div
                  key={i}
                  className={`h-full flex-1 rounded-[1px] transition-opacity hover:opacity-80 ${
                    isDown ? "bg-[#dc2626]" : isSlow ? "bg-[#d97706]" : "bg-[#16a34a]"
                  }`}
                  title={
                    isDown
                      ? `${stats.downMonitors} monitor(s) currently down`
                      : isSlow
                        ? `${stats.slowMonitors} monitor(s) currently slow`
                        : "Operational"
                  }
                />
              );
            })}
          </div>
          <div className="text-foreground flex items-center justify-between text-[11px] font-medium">
            <span>24 hours ago</span>
            <span>12 hours ago</span>
            <span>Now</span>
          </div>
        </div>
      </div>

      {/* Main charts: even 2x2 grid so both columns line up with no gaps */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <MetricAreaChart
          title="API response time by project"
          infoTooltip="Aggregated 95th percentile latency across edge ingestion probe clusters."
          data={timeSeries}
          height={200}
          unit="ms"
          threshold={{
            value: 650,
            label: "Overall response time 95th percentile = 650.00 ms",
            color: "#84cc16",
          }}
          series={[
            {
              key: "responseTime",
              name: "Response time",
              color: "#2563eb",
              unit: "ms",
            },
          ]}
          onDrillDown={(pt) =>
            toast.info(`Drill down timestamp: ${pt.timestamp} (${pt.responseTime} ms)`)
          }
        />

        <MetricAreaChart
          title="Error rate"
          infoTooltip="Percentage of failed requests (HTTP 5xx and probe timeouts)."
          data={timeSeries}
          height={200}
          unit="%"
          series={[
            {
              key: "errorRate",
              name: "Error rate",
              color: "#16a34a",
              unit: "%",
            },
          ]}
        />

        <MetricAreaChart
          title="Request throughput"
          infoTooltip="Inbound requests processed per minute."
          data={timeSeries}
          height={200}
          unit="req/m"
          series={[
            {
              key: "throughput",
              name: "Requests",
              color: "#0ea5e9",
              unit: "req/m",
            },
          ]}
        />

        <MetricAreaChart
          title="Data throughput"
          infoTooltip="Payload transmission rate across edge nodes."
          data={timeSeries}
          height={200}
          unit="KB/s"
          series={[
            {
              key: "dataThroughput",
              name: "Payload",
              color: "#2563eb",
              unit: "KB/s",
            },
          ]}
        />
      </div>

      {/* Two side-by-side 'No data' capable cards */}
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <MetricAreaChart
          title="Exception count"
          infoTooltip="Volume of unhandled runtime exceptions captured during interval."
          data={emptySeries}
          height={140}
          series={[
            {
              key: "exceptions",
              name: "Exceptions",
              color: "#dc2626",
            },
          ]}
        />

        <MetricAreaChart
          title="Slow query count"
          infoTooltip="Database queries exceeding 500ms execution duration."
          data={emptySeries}
          height={140}
          series={[
            {
              key: "slowQueries",
              name: "Slow queries",
              color: "#d97706",
            },
          ]}
        />
      </div>

      {/* Four StatCards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Total monitors"
          value={stats.totalMonitors}
          description="Registered endpoints across all regions"
          icon={<Activity className="size-4" />}
        />
        <StatCard
          label="Up"
          value={stats.upMonitors}
          statusColor="green"
          description="Healthy with normal latency"
          icon={<CheckCircle2 className="size-4 text-[#16a34a]" />}
        />
        <StatCard
          label="Down"
          value={stats.downMonitors}
          statusColor="red"
          description="Failed probes requiring attention"
          icon={<XCircle className="size-4 text-[#dc2626]" />}
        />
        <StatCard
          label="Open incidents"
          value={stats.openIncidents}
          statusColor={stats.openIncidents > 0 ? "amber" : "green"}
          description="Unresolved operational escalations"
          icon={<AlertTriangle className="size-4 text-[#d97706]" />}
        />
      </div>

      {/* Monitors Table */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-foreground text-base font-bold tracking-tight">Monitors</h2>
        </div>
        <MonitorsTable monitors={monitors} projectOptions={projectOptions} />
      </div>

      {/* Recent Incidents Table */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-foreground text-base font-bold tracking-tight">Recent incidents</h2>
        </div>
        <IncidentsTable incidents={incidents} />
      </div>
    </div>
  );
}
