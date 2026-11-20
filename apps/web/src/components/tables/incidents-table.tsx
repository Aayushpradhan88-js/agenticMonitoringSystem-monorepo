"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import { Incident } from "@/types";
import { DataTable } from "./data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { ExternalLink, CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface IncidentsTableProps {
  incidents: Incident[];
  isLoading?: boolean;
}

export function IncidentsTable({ incidents, isLoading = false }: IncidentsTableProps) {
  const router = useRouter();

  const columns: ColumnDef<Incident>[] = [
    {
      accessorKey: "id",
      header: "Incident ID",
      cell: ({ row }) => (
        <span className="text-foreground cursor-pointer font-mono text-xs font-bold hover:underline">
          {row.original.id}
        </span>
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
      accessorKey: "monitorName",
      header: "Monitor",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-normal">{row.original.monitorName}</span>
      ),
    },
    {
      accessorKey: "cause",
      header: "Root cause",
      cell: ({ row }) => (
        <span
          className="text-foreground block max-w-[280px] truncate text-xs font-medium"
          title={row.original.cause}
        >
          {row.original.cause}
        </span>
      ),
    },
    {
      accessorKey: "startedAt",
      header: "Started",
      cell: ({ row }) => {
        const d = new Date(row.original.startedAt);
        return (
          <span className="text-foreground text-xs font-normal whitespace-nowrap">
            {d.toLocaleDateString([], { month: "short", day: "numeric" })}{" "}
            {d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        );
      },
    },
    {
      accessorKey: "duration",
      header: "Duration",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">{row.original.duration}</span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <StatusBadge status={row.original.status} variant="pill" />,
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const inc = row.original;
        return (
          <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
            {inc.status === "open" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await api("POST", `/incidents/${inc.id}/resolve`);
                    toast.success(`Incident on ${inc.monitorName} resolved`);
                    router.refresh();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
                className="border-border text-foreground hover:bg-accent h-7 gap-1 px-2 text-[11px] font-semibold"
              >
                <CheckCircle className="size-3 text-[#16a34a]" />
                Resolve
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => router.push(`/dashboard/incidents/${inc.id}`)}
                className="text-foreground hover:bg-accent size-7 p-0"
                aria-label="View"
              >
                <ExternalLink className="size-3.5" />
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  const filters = [
    {
      key: "status",
      label: "Status",
      options: [
        { label: "Open", value: "open" },
        { label: "Resolved", value: "resolved" },
      ],
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={incidents}
      searchKey="cause"
      searchPlaceholder="Search incidents by cause..."
      filters={filters}
      isLoading={isLoading}
      onRowClick={(inc) => router.push(`/dashboard/incidents/${inc.id}`)}
      emptyTitle="No incidents logged"
      emptyDescription="All services and probes are operating without disruptions."
    />
  );
}
