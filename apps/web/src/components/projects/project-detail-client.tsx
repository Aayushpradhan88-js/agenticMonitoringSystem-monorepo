"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Project,
  Monitor,
  Incident,
  ErrorGroup,
  SlowRoute,
  SlowQuery,
  AlertRule,
  TimeSeriesPoint,
} from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { StatCard } from "@/components/shared/stat-card";
import { MetricAreaChart } from "@/components/charts/metric-area-chart";
import { MonitorsTable } from "@/components/tables/monitors-table";
import { IncidentsTable } from "@/components/tables/incidents-table";
import { ErrorsTable } from "@/components/tables/errors-table";
import { DataTable } from "@/components/tables/data-table";
import { CopyButton } from "@/components/shared/copy-button";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowLeft,
  RotateCw,
  Activity,
  AlertTriangle,
  Bug,
  Terminal,
  ShieldCheck,
} from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface ProjectDetailClientProps {
  project: Project;
  monitors: Monitor[];
  incidents: Incident[];
  errors: ErrorGroup[];
  slowRoutes: SlowRoute[];
  slowQueries: SlowQuery[];
  alertRules: AlertRule[];
  timeSeries: TimeSeriesPoint[];
  ingestUrl: string;
}

export function ProjectDetailClient({
  project,
  monitors,
  incidents,
  errors,
  slowRoutes,
  slowQueries,
  alertRules,
  timeSeries,
  ingestUrl,
}: ProjectDetailClientProps) {
  // The API only returns a key's prefix; the full key is visible once, right after it is created.
  const [apiKey, setApiKey] = useState(project.apiKey || "No key yet");

  const handleRegenerateKey = async () => {
    try {
      const created = await api<{ key: string }>("POST", "/api-keys", {
        projectId: project.id,
        name: `${project.name} key`,
      });
      setApiKey(created.key);
      toast.success("New API key created. Copy it now; it will not be shown again.");
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const installCmd = "npm install @opentelemetry/api @opentelemetry/auto-instrumentations-node";
  const startCmd = "node --require @opentelemetry/auto-instrumentations-node/register server.js";
  // Until a new key is generated we only know its prefix (ends in "…").
  const fullKey = apiKey !== "No key yet" && !apiKey.endsWith("…");
  const envSnippet = [
    `OTEL_SERVICE_NAME=${project.slug}`,
    `OTEL_EXPORTER_OTLP_ENDPOINT=${ingestUrl}/otlp`,
    `OTEL_EXPORTER_OTLP_HEADERS=X-DP-Key=${fullKey ? apiKey : "<your API key>"}`,
    `OTEL_RESOURCE_ATTRIBUTES=deployment.environment=${project.environment}`,
    "OTEL_METRICS_EXPORTER=none",
  ].join("\n");

  const routeColumns: ColumnDef<SlowRoute>[] = [
    {
      accessorKey: "method",
      header: "Method",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-bold text-[#16a34a]">{row.original.method}</span>
      ),
    },
    {
      accessorKey: "route",
      header: "Route path",
      cell: ({ row }) => (
        <span className="text-foreground font-mono text-xs font-semibold">
          {row.original.route}
        </span>
      ),
    },
    {
      accessorKey: "requestCount",
      header: "Requests",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">
          {row.original.requestCount.toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "p95",
      header: "P95 Latency",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-[#d97706]">{row.original.p95} ms</span>
      ),
    },
    {
      accessorKey: "errorRate",
      header: "Error %",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">{row.original.errorRate}%</span>
      ),
    },
  ];

  const ruleColumns: ColumnDef<AlertRule>[] = [
    {
      accessorKey: "name",
      header: "Rule name",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">{row.original.name}</span>
      ),
    },
    {
      accessorKey: "metric",
      header: "Metric",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold uppercase">
          {row.original.metric}
        </span>
      ),
    },
    {
      id: "threshold",
      header: "Threshold",
      cell: ({ row }) => (
        <span className="text-foreground font-mono text-xs font-semibold">
          {row.original.operator} {row.original.threshold} {row.original.unit}
        </span>
      ),
    },
    {
      accessorKey: "enabled",
      header: "Status",
      cell: ({ row }) => (
        <StatusBadge status={row.original.enabled ? "active" : "paused"} variant="pill" />
      ),
    },
  ];

  const queryColumns: ColumnDef<SlowQuery>[] = [
    {
      accessorKey: "query",
      header: "Sanitized query",
      cell: ({ row }) => (
        <span className="text-foreground font-mono text-xs font-bold">{row.original.query}</span>
      ),
    },
    {
      accessorKey: "avgDuration",
      header: "Avg duration",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">{row.original.avgDuration} ms</span>
      ),
    },
    {
      accessorKey: "maxDuration",
      header: "Max duration",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">{row.original.maxDuration} ms</span>
      ),
    },
    {
      accessorKey: "count",
      header: "Calls",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">{row.original.count}</span>
      ),
    },
    {
      accessorKey: "route",
      header: "Origin route",
      cell: ({ row }) => (
        <span className="text-foreground font-mono text-xs font-medium">{row.original.route}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/projects">
          <Button
            variant="outline"
            size="sm"
            className="border-border text-foreground hover:bg-accent h-8 gap-1 rounded-md px-2.5 text-xs font-semibold"
          >
            <ArrowLeft className="size-3.5" />
            <span>All projects</span>
          </Button>
        </Link>
      </div>

      <PageHeader
        title={project.name}
        description={project.description}
        badge={<StatusBadge status={project.status} variant="pill" />}
      />

      <Tabs defaultValue="overview" className="w-full space-y-5">
        <TabsList className="border-border bg-muted h-9 rounded-md border p-1">
          <TabsTrigger
            value="overview"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Overview
          </TabsTrigger>
          <TabsTrigger
            value="monitors"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Monitors ({monitors.length})
          </TabsTrigger>
          <TabsTrigger
            value="errors"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Errors ({errors.length})
          </TabsTrigger>
          <TabsTrigger
            value="performance"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Performance
          </TabsTrigger>
          <TabsTrigger
            value="alerts"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Alerts
          </TabsTrigger>
          <TabsTrigger
            value="settings"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Settings & SDK
          </TabsTrigger>
        </TabsList>

        {/* Overview Tab */}
        <TabsContent value="overview" className="space-y-5">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard
              label="Active monitors"
              value={monitors.length}
              statusColor="green"
              description="Synthetic uptime probes"
              icon={<Activity className="text-foreground size-4" />}
            />
            <StatCard
              label="Open outages"
              value={incidents.filter((i) => i.status === "open").length}
              statusColor={
                incidents.filter((i) => i.status === "open").length > 0 ? "red" : "green"
              }
              description="Current disruptions"
              icon={<AlertTriangle className="text-foreground size-4" />}
            />
            <StatCard
              label="Unresolved errors"
              value={errors.filter((e) => e.status === "unresolved").length}
              statusColor={
                errors.filter((e) => e.status === "unresolved").length > 0 ? "amber" : "green"
              }
              description="Runtime exceptions"
              icon={<Bug className="text-foreground size-4" />}
            />
            <StatCard
              label="Environment"
              value={project.environment.toUpperCase()}
              description="Deploy target tier"
              icon={<ShieldCheck className="text-foreground size-4" />}
            />
          </div>

          <MetricAreaChart
            title="Project response latency trend"
            data={timeSeries}
            height={240}
            unit="ms"
            threshold={{
              value: 450,
              label: "Target response time = 450.00 ms",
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
          />

          <div className="space-y-3">
            <h3 className="text-foreground text-sm font-bold">Project monitors</h3>
            <MonitorsTable monitors={monitors} showProjectFilter={false} />
          </div>

          <div className="space-y-3">
            <h3 className="text-foreground text-sm font-bold">Recent project incidents</h3>
            <IncidentsTable incidents={incidents} />
          </div>
        </TabsContent>

        {/* Monitors Tab */}
        <TabsContent value="monitors" className="space-y-4">
          <MonitorsTable monitors={monitors} showProjectFilter={false} />
        </TabsContent>

        {/* Errors Tab */}
        <TabsContent value="errors" className="space-y-4">
          <ErrorsTable errors={errors} />
        </TabsContent>

        {/* Performance Tab */}
        <TabsContent value="performance" className="space-y-5">
          <MetricAreaChart
            title="Endpoint latency profiling"
            data={timeSeries}
            height={220}
            unit="ms"
            series={[
              {
                key: "responseTime",
                name: "Latency",
                color: "#2563eb",
                unit: "ms",
              },
            ]}
          />
          <div className="space-y-3">
            <h3 className="text-foreground text-sm font-bold">Slow API routes</h3>
            <DataTable
              columns={routeColumns}
              data={slowRoutes}
              searchKey="route"
              searchPlaceholder="Filter project routes..."
            />
          </div>
          <div className="space-y-3">
            <h3 className="text-foreground text-sm font-bold">Slow database queries</h3>
            <DataTable
              columns={queryColumns}
              data={slowQueries}
              searchKey="query"
              searchPlaceholder="Filter project queries..."
            />
          </div>
        </TabsContent>

        {/* Alerts Tab */}
        <TabsContent value="alerts" className="space-y-4">
          <DataTable
            columns={ruleColumns}
            data={alertRules}
            searchKey="name"
            searchPlaceholder="Filter rules..."
          />
        </TabsContent>

        {/* Settings Tab (API Key, SDK snippet) */}
        <TabsContent value="settings" className="space-y-6">
          <div className="border-border bg-card space-y-4 rounded-md border p-6">
            <div className="border-border flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="text-foreground text-sm font-bold">
                  Project Ingestion API Key (DSN)
                </h3>
                <p className="text-foreground mt-0.5 text-xs font-normal">
                  Send errors, custom metrics and slow-query telemetry to DP Monitor.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={handleRegenerateKey}
                className="border-border text-foreground hover:bg-accent h-8 gap-1.5 rounded-md text-xs font-semibold"
              >
                <RotateCw className="size-3.5" />
                <span>Regenerate key</span>
              </Button>
            </div>

            <div className="flex items-center gap-3">
              <div className="border-border bg-muted text-foreground flex-1 rounded-md border px-3 py-2 font-mono text-xs font-bold">
                {apiKey}
              </div>
              <CopyButton value={apiKey} label="API key" />
            </div>
          </div>

          {/* SDK Install Snippet */}
          <div className="border-border bg-card space-y-4 rounded-md border p-6">
            <div className="border-border flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Terminal className="size-4 text-[#16a34a]" />
                <h3 className="text-foreground text-sm font-bold">SDK Installation & Setup</h3>
              </div>
            </div>

            <div className="space-y-3">
              <p className="text-foreground text-xs font-normal">
                Any OpenTelemetry SDK can send traces and errors here. For a Node.js app (Express,
                Next.js, NestJS…) no code changes are needed:
              </p>
              <span className="text-foreground block text-xs font-bold">
                1. Install the auto-instrumentation
              </span>
              <div className="border-border bg-muted text-foreground flex items-center justify-between rounded-md border p-3 font-mono text-xs">
                <code>{installCmd}</code>
                <CopyButton value={installCmd} label="Install command" />
              </div>

              <span className="text-foreground block pt-2 text-xs font-bold">
                2. Set these environment variables on the app
              </span>
              <div className="border-border bg-card text-foreground relative rounded-md border border-l-4 border-l-[#16a34a] p-3 font-mono text-xs leading-relaxed">
                <pre className="whitespace-pre-wrap">{envSnippet}</pre>
                <div className="absolute top-2 right-2">
                  <CopyButton value={envSnippet} label="Environment variables" />
                </div>
              </div>

              <span className="text-foreground block pt-2 text-xs font-bold">
                3. Start the app with the instrumentation loaded
              </span>
              <div className="border-border bg-muted text-foreground flex items-center justify-between rounded-md border p-3 font-mono text-xs">
                <code>{startCmd}</code>
                <CopyButton value={startCmd} label="Start command" />
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
