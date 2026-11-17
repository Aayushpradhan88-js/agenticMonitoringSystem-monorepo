"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Incident, Check } from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { ArrowLeft, CheckCircle, Clock, AlertTriangle, FolderKanban, Activity } from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";
import { AIInsightCard } from "@/components/ai/ai-insight-card";

interface IncidentDetailClientProps {
  incident: Incident;
  failedChecks: Check[];
}

export function IncidentDetailClient({ incident, failedChecks }: IncidentDetailClientProps) {
  const router = useRouter();
  const [status, setStatus] = useState(incident.status);

  const handleResolve = async () => {
    try {
      await api("POST", `/incidents/${incident.id}/resolve`);
      setStatus("resolved");
      toast.success("Incident marked as resolved");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const checkColumns: ColumnDef<Check>[] = [
    {
      accessorKey: "timestamp",
      header: "Probe timestamp",
      cell: ({ row }) => {
        const d = new Date(row.original.timestamp);
        return (
          <span className="text-xs font-semibold text-foreground">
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
      accessorKey: "statusCode",
      header: "HTTP status",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-bold text-[#dc2626]">
          {row.original.statusCode}
        </span>
      ),
    },
    {
      accessorKey: "responseTime",
      header: "Response time",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-foreground">{row.original.responseTime} ms</span>
      ),
    },
    {
      accessorKey: "errorMessage",
      header: "Probe error details",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-foreground">
          {row.original.errorMessage || "Unknown error"}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/dashboard/incidents">
          <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1 rounded-md border-border px-2.5 text-xs font-semibold text-foreground hover:bg-accent"
          >
            <ArrowLeft className="size-3.5" />
            <span>All incidents</span>
          </Button>
        </Link>
      </div>

      <PageHeader
        title={`Incident ${incident.id}: ${incident.cause}`}
        description={`Root cause breakdown and escalation audit trail for ${incident.monitorName}.`}
        badge={<StatusBadge status={status} variant="pill" />}
      >
        {status === "open" && (
          <Button
            onClick={handleResolve}
            className="h-8 gap-1.5 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]"
          >
            <CheckCircle className="size-3.5" />
            <span>Mark resolved</span>
          </Button>
        )}
      </PageHeader>

      {/* Summary StatCards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Project"
          value={incident.projectName}
          description="Affected project cluster"
          icon={<FolderKanban className="size-4 text-foreground" />}
        />
        <StatCard
          label="Monitor"
          value={incident.monitorName}
          description="Target endpoint probe"
          icon={<Activity className="size-4 text-foreground" />}
        />
        <StatCard
          label="Duration"
          value={incident.duration}
          statusColor={status === "open" ? "red" : "green"}
          description="Total elapsed downtime"
          icon={<Clock className="size-4 text-foreground" />}
        />
        <StatCard
          label="Status"
          value={status === "open" ? "Active outage" : "Remediated"}
          statusColor={status === "open" ? "red" : "green"}
          description="Current operational state"
          icon={<AlertTriangle className="size-4 text-foreground" />}
        />
      </div>

      <AIInsightCard
        title="AI incident summary"
        path={`/incidents/${incident.id}/ai-summary`}
        generatePath={`/incidents/${incident.id}/ai-summary`}
        emptyText="A summary is generated automatically when the incident resolves, or generate one now."
      />

      {/* Vertical Timeline */}
      <div className="space-y-4 rounded-md border border-border bg-card p-6">
        <h2 className="border-b border-border pb-3 text-base font-bold text-foreground">
          Incident timeline & escalation log
        </h2>

        <div className="relative space-y-6 pl-6 before:absolute before:top-2 before:bottom-2 before:left-2 before:w-[2px] before:bg-border">
          {incident.timeline.map((event) => {
            const isAlert = event.type === "alert";
            const isFailed = event.type === "failed";
            const isOpened = event.type === "opened";

            return (
              <div key={event.id} className="group relative">
                {/* Dot */}
                <div
                  className={`absolute top-1 -left-[27px] size-3 rounded-[2px] border-2 border-white ring-1 ${
                    isFailed || isOpened
                      ? "bg-[#dc2626] ring-[#dc2626]"
                      : isAlert
                        ? "bg-[#d97706] ring-[#d97706]"
                        : "bg-[#16a34a] ring-[#16a34a]"
                  }`}
                />

                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-foreground">{event.title}</span>
                    <span className="text-[11px] font-semibold text-foreground">
                      {new Date(event.timestamp).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed font-normal text-foreground">
                    {event.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Table of Failed Checks */}
      <div className="space-y-3">
        <h2 className="text-base font-bold tracking-tight text-foreground">
          Failed probe checks during incident
        </h2>
        <DataTable
          columns={checkColumns}
          data={failedChecks}
          searchKey="errorMessage"
          searchPlaceholder="Filter failed checks..."
          emptyTitle="No failed checks recorded"
          emptyDescription="Failed checks during this window will be cataloged here."
        />
      </div>
    </div>
  );
}
