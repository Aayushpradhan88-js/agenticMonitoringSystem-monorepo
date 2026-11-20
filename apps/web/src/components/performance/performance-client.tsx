"use client";

import React, { useState } from "react";
import { Sparkles } from "lucide-react";
import { SlowRoute, SlowQuery, TimeSeriesPoint } from "@/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { AIInsightCard } from "@/components/ai/ai-insight-card";
import { PageHeader } from "@/components/shared/page-header";
import { MetricAreaChart } from "@/components/charts/metric-area-chart";
import { DataTable } from "@/components/tables/data-table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ColumnDef } from "@tanstack/react-table";
import { CopyButton } from "@/components/shared/copy-button";

interface PerformanceClientProps {
  slowRoutes: SlowRoute[];
  slowQueries: SlowQuery[];
  timeSeries: TimeSeriesPoint[];
}

export function PerformanceClient({ slowRoutes, slowQueries, timeSeries }: PerformanceClientProps) {
  const [tipsFor, setTipsFor] = useState<SlowRoute | null>(null);
  const routeColumns: ColumnDef<SlowRoute>[] = [
    {
      accessorKey: "method",
      header: "Method",
      cell: ({ row }) => (
        <span
          className={`font-mono text-xs font-bold ${
            row.original.method === "GET"
              ? "text-[#16a34a]"
              : row.original.method === "POST"
                ? "text-[#2563eb]"
                : "text-[#d97706]"
          }`}
        >
          {row.original.method}
        </span>
      ),
    },
    {
      accessorKey: "route",
      header: "API route endpoint",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-foreground max-w-[280px] truncate font-mono text-xs font-bold">
            {row.original.route}
          </span>
          <span className="text-foreground text-[11px] font-medium">
            {row.original.projectName}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "requestCount",
      header: "Calls",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold">
          {row.original.requestCount.toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "p50",
      header: "P50",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">{row.original.p50} ms</span>
      ),
    },
    {
      accessorKey: "p95",
      header: "P95",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-[#d97706]">{row.original.p95} ms</span>
      ),
    },
    {
      accessorKey: "p99",
      header: "P99",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-[#dc2626]">{row.original.p99} ms</span>
      ),
    },
    {
      accessorKey: "errorRate",
      header: "Error %",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">{row.original.errorRate}%</span>
      ),
    },
    {
      id: "tips",
      header: "",
      cell: ({ row }) => (
        <Button
          variant="outline"
          size="sm"
          onClick={() => setTipsFor(row.original)}
          className="border-border text-foreground hover:bg-accent h-7 gap-1 rounded-md px-2 text-[11px] font-semibold"
        >
          <Sparkles className="size-3 text-[#7c3aed]" />
          AI tips
        </Button>
      ),
    },
  ];

  const queryColumns: ColumnDef<SlowQuery>[] = [
    {
      accessorKey: "query",
      header: "Sanitized SQL query",
      cell: ({ row }) => (
        <div className="flex max-w-[420px] items-center gap-2">
          <span className="text-foreground block truncate font-mono text-[11px] font-normal">
            {row.original.query}
          </span>
          <CopyButton value={row.original.query} size="xs" />
        </div>
      ),
    },
    {
      accessorKey: "projectName",
      header: "Project",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold">{row.original.projectName}</span>
      ),
    },
    {
      accessorKey: "avgDuration",
      header: "Avg time",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-[#d97706]">{row.original.avgDuration} ms</span>
      ),
    },
    {
      accessorKey: "maxDuration",
      header: "Max time",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-[#dc2626]">{row.original.maxDuration} ms</span>
      ),
    },
    {
      accessorKey: "count",
      header: "Count",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold">
          {row.original.count.toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "route",
      header: "Triggering route",
      cell: ({ row }) => (
        <span className="text-foreground block max-w-[160px] truncate font-mono text-[11px] font-normal">
          {row.original.route}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Application Performance (APM)"
        description="Low-latency route profiling and slow SQL/Prisma query tracing."
      />

      <Tabs defaultValue="apis" className="w-full space-y-5">
        <TabsList className="border-border bg-muted h-9 rounded-md border p-1">
          <TabsTrigger
            value="apis"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-4 py-1 text-xs font-bold"
          >
            Slow APIs
          </TabsTrigger>
          <TabsTrigger
            value="queries"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-4 py-1 text-xs font-bold"
          >
            Slow queries
          </TabsTrigger>
        </TabsList>

        {/* Slow APIs Tab */}
        <TabsContent value="apis" className="space-y-5">
          <MetricAreaChart
            title="API response time percentiles"
            infoTooltip="Latency trend across all active endpoints."
            data={timeSeries}
            height={240}
            unit="ms"
            threshold={{
              value: 500,
              label: "API P95 Target = 500.00 ms",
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
            <h3 className="text-foreground text-sm font-bold tracking-tight">
              Slowest API endpoints
            </h3>
            <DataTable
              columns={routeColumns}
              data={slowRoutes}
              searchKey="route"
              searchPlaceholder="Filter routes by path..."
              emptyTitle="No slow APIs detected"
              emptyDescription="All endpoints meet response time SLO thresholds."
            />
          </div>
        </TabsContent>

        {/* Slow Queries Tab */}
        <TabsContent value="queries" className="space-y-5">
          <MetricAreaChart
            title="Database query execution latency"
            infoTooltip="Database execution times captured by query hooks."
            data={timeSeries}
            height={240}
            unit="ms"
            threshold={{
              value: 600,
              label: "Query Execution Limit = 600.00 ms",
              color: "#84cc16",
            }}
            series={[
              {
                key: "responseTime",
                name: "Query duration",
                color: "#0ea5e9",
                unit: "ms",
              },
            ]}
          />

          <div className="space-y-3">
            <h3 className="text-foreground text-sm font-bold tracking-tight">
              Slow SQL / ORM queries
            </h3>
            <DataTable
              columns={queryColumns}
              data={slowQueries}
              searchKey="query"
              searchPlaceholder="Filter by query text..."
              emptyTitle="No slow queries recorded"
              emptyDescription="Database operations are running under latency threshold."
            />
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={tipsFor !== null} onOpenChange={(open) => !open && setTipsFor(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogTitle className="font-mono text-sm">
            {tipsFor?.method} {tipsFor?.route}
          </DialogTitle>
          {tipsFor && (
            <AIInsightCard
              title="AI optimisation tips"
              path={`/performance/tips?${new URLSearchParams({ projectId: tipsFor.projectId, method: tipsFor.method, route: tipsFor.route })}`}
              generatePath="/performance/tips"
              generateBody={{
                projectId: tipsFor.projectId,
                method: tipsFor.method,
                route: tipsFor.route,
              }}
              emptyText="Generate tips from this route's latency and its slowest spans and queries over the last 24 hours."
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
