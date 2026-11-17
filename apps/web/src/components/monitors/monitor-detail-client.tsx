"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Monitor, Check, Incident, TimeSeriesPoint } from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { StatCard } from "@/components/shared/stat-card";
import { UptimeBar } from "@/components/shared/uptime-bar";
import { MetricAreaChart } from "@/components/charts/metric-area-chart";
import { DataTable } from "@/components/tables/data-table";
import { IncidentsTable } from "@/components/tables/incidents-table";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { CopyButton } from "@/components/shared/copy-button";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Pause, Play, Edit2, Trash2, ArrowLeft, ShieldCheck, Clock, Activity } from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface MonitorDetailClientProps {
  monitor: Monitor;
  checks: Check[];
  incidents: Incident[];
  timeSeries: TimeSeriesPoint[];
}

export function MonitorDetailClient({
  monitor,
  checks,
  incidents,
  timeSeries,
}: MonitorDetailClientProps) {
  const router = useRouter();
  const [isPaused, setIsPaused] = useState(monitor.status === "paused");
  const [deleteOpen, setDeleteOpen] = useState(false);

  const handleTogglePause = async () => {
    try {
      await api("POST", `/monitors/${monitor.id}/${isPaused ? "resume" : "pause"}`);
      setIsPaused(!isPaused);
      toast.success(
        isPaused ? `Resumed probes for ${monitor.name}` : `Paused probes for ${monitor.name}`,
      );
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handleDelete = async () => {
    try {
      await api("DELETE", `/monitors/${monitor.id}`);
      toast.success(`Monitor ${monitor.name} deleted`);
      router.push("/dashboard/monitors");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const checkColumns: ColumnDef<Check>[] = [
    {
      accessorKey: "timestamp",
      header: "Timestamp",
      cell: ({ row }) => {
        const d = new Date(row.original.timestamp);
        return (
          <span className="text-xs font-medium text-foreground">
            {d.toLocaleDateString([], { month: "short", day: "numeric" })}{" "}
            {d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </span>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <StatusBadge status={row.original.status} variant="pill" />,
    },
    {
      accessorKey: "responseTime",
      header: "Response time",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-foreground">{row.original.responseTime} ms</span>
      ),
    },
    {
      accessorKey: "statusCode",
      header: "Status code",
      cell: ({ row }) => (
        <span
          className={`font-mono text-xs font-bold ${
            row.original.statusCode >= 400 ? "text-[#dc2626]" : "text-[#16a34a]"
          }`}
        >
          {row.original.statusCode}
        </span>
      ),
    },
    {
      accessorKey: "errorMessage",
      header: "Message",
      cell: ({ row }) => (
        <span className="block max-w-[260px] truncate text-xs font-normal text-foreground">
          {row.original.errorMessage || "Check passed without assertions"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Back button */}
      <div>
        <Link href="/dashboard/monitors">
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1 rounded-md border-border px-2.5 text-xs font-semibold text-foreground hover:bg-accent"
          >
            <ArrowLeft className="size-3.5" />
            <span>All monitors</span>
          </Button>
        </Link>
      </div>

      {/* Header with name, URL, status badge, actions */}
      <PageHeader
        title={monitor.name}
        description={monitor.url}
        badge={<StatusBadge status={isPaused ? "paused" : monitor.status} variant="pill" />}
      >
        <CopyButton value={monitor.url} label="URL" />
        <Button
          variant="outline"
          size="sm"
          onClick={handleTogglePause}
          className="h-8 gap-1.5 rounded-md border-border text-xs font-semibold text-foreground hover:bg-accent"
        >
          {isPaused ? (
            <>
              <Play className="size-3.5 text-[#16a34a]" />
              <span>Resume</span>
            </>
          ) : (
            <>
              <Pause className="size-3.5 text-foreground" />
              <span>Pause</span>
            </>
          )}
        </Button>
        <Link href={`/dashboard/monitors/${monitor.id}/edit`}>
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 rounded-md border-border text-xs font-semibold text-foreground hover:bg-accent"
          >
            <Edit2 className="size-3.5 text-foreground" />
            <span>Edit</span>
          </Button>
        </Link>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setDeleteOpen(true)}
          className="h-8 gap-1.5 rounded-md border-border text-xs font-semibold text-[#dc2626] hover:bg-red-500/15"
        >
          <Trash2 className="size-3.5" />
          <span>Delete</span>
        </Button>
      </PageHeader>

      {/* StatCards: Uptime 24h, 7d, 30d, avg response, SSL expiry */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard
          label="24h uptime"
          value={`${monitor.uptime24h.toFixed(1)}%`}
          statusColor={monitor.uptime24h >= 99 ? "green" : "red"}
          icon={<Activity className="size-4 text-foreground" />}
        />
        <StatCard
          label="7d uptime"
          value={`${monitor.uptime7d.toFixed(1)}%`}
          statusColor={monitor.uptime7d >= 99 ? "green" : "amber"}
          icon={<Activity className="size-4 text-foreground" />}
        />
        <StatCard
          label="30d uptime"
          value={`${monitor.uptime30d.toFixed(1)}%`}
          statusColor={monitor.uptime30d >= 98 ? "green" : "amber"}
          icon={<Activity className="size-4 text-foreground" />}
        />
        <StatCard
          label="Avg response"
          value={`${monitor.avgResponseTime} ms`}
          statusColor={monitor.avgResponseTime < 400 ? "green" : "amber"}
          icon={<Clock className="size-4 text-foreground" />}
        />
        <StatCard
          label="SSL expiry"
          value={monitor.sslExpiryDays !== null ? `${monitor.sslExpiryDays} days` : "N/A"}
          statusColor={monitor.sslExpiryDays && monitor.sslExpiryDays < 15 ? "red" : "green"}
          icon={<ShieldCheck className="size-4 text-foreground" />}
        />
      </div>

      {/* 30-day horizontal Uptime Bar */}
      <UptimeBar uptimePercentage={monitor.uptime30d} />

      {/* Response time area chart with threshold */}
      <MetricAreaChart
        title="Probe response time"
        infoTooltip="Response duration recorded across all probe locations over time."
        data={timeSeries}
        height={260}
        unit="ms"
        threshold={{
          value: 300,
          label: "Target SLA latency = 300.00 ms",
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

      {/* Tabs: Check history, Incidents, Settings summary */}
      <Tabs defaultValue="history" className="w-full space-y-4">
        <TabsList className="h-9 rounded-md border border-border bg-muted p-1">
          <TabsTrigger
            value="history"
            className="rounded-md px-3 py-1 text-xs font-semibold text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground"
          >
            Check history ({checks.length})
          </TabsTrigger>
          <TabsTrigger
            value="incidents"
            className="rounded-md px-3 py-1 text-xs font-semibold text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground"
          >
            Incidents ({incidents.length})
          </TabsTrigger>
          <TabsTrigger
            value="settings"
            className="rounded-md px-3 py-1 text-xs font-semibold text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground"
          >
            Settings summary
          </TabsTrigger>
        </TabsList>

        <TabsContent value="history" className="space-y-4">
          <DataTable
            columns={checkColumns}
            data={checks}
            searchKey="errorMessage"
            searchPlaceholder="Filter checks..."
            emptyTitle="No checks recorded"
            emptyDescription="Checks will appear after the first scheduled interval."
          />
        </TabsContent>

        <TabsContent value="incidents" className="space-y-4">
          <IncidentsTable incidents={incidents} />
        </TabsContent>

        <TabsContent value="settings" className="space-y-4">
          <div className="space-y-4 rounded-md border border-border bg-card p-6">
            <h3 className="border-b border-border pb-2 text-sm font-bold text-foreground">
              Probe configuration details
            </h3>
            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div>
                <span className="block font-bold text-foreground">Check frequency</span>
                <span className="font-normal text-foreground">
                  Every {monitor.intervalMinutes} minute(s)
                </span>
              </div>
              <div>
                <span className="block font-bold text-foreground">Probe timeout</span>
                <span className="font-normal text-foreground">{monitor.timeoutSeconds} seconds</span>
              </div>
              <div>
                <span className="block font-bold text-foreground">Expected HTTP status code</span>
                <span className="font-normal text-foreground">{monitor.expectedStatusCode}</span>
              </div>
              <div>
                <span className="block font-bold text-foreground">Keyword assertion</span>
                <span className="font-mono font-normal text-foreground">
                  {monitor.keyword ? monitor.keyword : "None"}
                </span>
              </div>
              <div>
                <span className="block font-bold text-foreground">Project association</span>
                <span className="font-normal text-foreground">{monitor.projectName}</span>
              </div>
              <div>
                <span className="block font-bold text-foreground">SSL check</span>
                <span className="font-normal text-foreground">Enabled (auto-probed)</span>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete monitor"
        description={`Are you sure you want to delete ${monitor.name}? All historical uptime records, checks, and metrics will be permanently removed.`}
        confirmLabel="Delete monitor"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  );
}
