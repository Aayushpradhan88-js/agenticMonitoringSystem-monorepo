"use client";

import React from "react";
import { SlowRoute, SlowQuery, TimeSeriesPoint } from "@/types";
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
          <span className="max-w-[280px] truncate font-mono text-xs font-bold text-black">
            {row.original.route}
          </span>
          <span className="text-[11px] font-medium text-black">{row.original.projectName}</span>
        </div>
      ),
    },
    {
      accessorKey: "requestCount",
      header: "Calls",
      cell: ({ row }) => (
        <span className="text-xs font-semibold text-black">
          {row.original.requestCount.toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "p50",
      header: "P50",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-black">{row.original.p50} ms</span>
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
        <span className="text-xs font-bold text-black">{row.original.errorRate}%</span>
      ),
    },
  ];

  const queryColumns: ColumnDef<SlowQuery>[] = [
    {
      accessorKey: "query",
      header: "Sanitized SQL query",
      cell: ({ row }) => (
        <div className="flex max-w-[420px] items-center gap-2">
          <span className="block truncate font-mono text-[11px] font-normal text-black">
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
        <span className="text-xs font-semibold text-black">{row.original.projectName}</span>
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
        <span className="text-xs font-semibold text-black">
          {row.original.count.toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "route",
      header: "Triggering route",
      cell: ({ row }) => (
        <span className="block max-w-[160px] truncate font-mono text-[11px] font-normal text-black">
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
        <TabsList className="h-9 rounded-md border border-[#dde5dd] bg-[#f7faf7] p-1">
          <TabsTrigger
            value="apis"
            className="rounded-md px-4 py-1 text-xs font-bold text-black data-[state=active]:bg-white data-[state=active]:text-black"
          >
            Slow APIs
          </TabsTrigger>
          <TabsTrigger
            value="queries"
            className="rounded-md px-4 py-1 text-xs font-bold text-black data-[state=active]:bg-white data-[state=active]:text-black"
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
            <h3 className="text-sm font-bold tracking-tight text-black">Slowest API endpoints</h3>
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
            <h3 className="text-sm font-bold tracking-tight text-black">Slow SQL / ORM queries</h3>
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
    </div>
  );
}
