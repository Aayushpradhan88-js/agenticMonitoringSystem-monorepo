"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import { Monitor } from "@/types";
import { DataTable } from "./data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { MoreHorizontal, ExternalLink, Play, Pause, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface MonitorsTableProps {
  monitors: Monitor[];
  showProjectFilter?: boolean;
  projectOptions?: { label: string; value: string }[];
  isLoading?: boolean;
}

export function MonitorsTable({
  monitors,
  showProjectFilter = true,
  projectOptions = [],
  isLoading = false,
}: MonitorsTableProps) {
  const router = useRouter();

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      toast.success(done);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const columns: ColumnDef<Monitor>[] = [
    {
      accessorKey: "name",
      header: "Monitor name",
      cell: ({ row }) => {
        const m = row.original;
        return (
          <div className="flex flex-col">
            <span className="text-foreground cursor-pointer text-xs font-bold hover:underline">
              {m.name}
            </span>
            <span className="text-foreground text-[11px] font-normal">
              {m.method} • Every {m.intervalMinutes}m
            </span>
          </div>
        );
      },
    },
    {
      accessorKey: "projectName",
      header: "Project",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold">{row.original.projectName}</span>
      ),
    },
    {
      accessorKey: "url",
      header: "URL Endpoint",
      cell: ({ row }) => (
        <span
          className="text-foreground block max-w-[220px] truncate font-mono text-[11px] font-normal"
          title={row.original.url}
        >
          {row.original.url}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <StatusBadge status={row.original.status} variant="pill" />,
    },
    {
      accessorKey: "uptime30d",
      header: "30d Uptime",
      cell: ({ row }) => {
        const val = row.original.uptime30d;
        return (
          <span
            className={`text-xs font-bold ${
              val >= 99.5 ? "text-[#16a34a]" : val >= 95 ? "text-[#d97706]" : "text-[#dc2626]"
            }`}
          >
            {val.toFixed(2)}%
          </span>
        );
      },
    },
    {
      accessorKey: "avgResponseTime",
      header: "Avg response",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold">
          {row.original.avgResponseTime} ms
        </span>
      ),
    },
    {
      accessorKey: "lastCheckedAt",
      header: "Last check",
      cell: ({ row }) => {
        if (!row.original.lastCheckedAt) {
          return <span className="text-foreground text-xs font-normal">Not yet</span>;
        }
        const d = new Date(row.original.lastCheckedAt);
        return (
          <span className="text-foreground text-xs font-normal whitespace-nowrap">
            {d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        );
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const m = row.original;
        return (
          <div onClick={(e) => e.stopPropagation()}>
            <DropdownMenu>
              <DropdownMenuTrigger
                className="text-foreground hover:bg-accent flex size-7 cursor-pointer items-center justify-center rounded-md"
                aria-label="Actions"
              >
                <MoreHorizontal className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="border-border bg-card w-36 rounded-md border p-1 text-xs shadow-none"
              >
                <DropdownMenuItem
                  onClick={() => router.push(`/dashboard/monitors/${m.id}`)}
                  className="text-foreground hover:bg-accent cursor-pointer text-xs font-semibold"
                >
                  <ExternalLink className="mr-2 size-3.5" />
                  View details
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() =>
                    run(
                      () =>
                        api(
                          "POST",
                          `/monitors/${m.id}/${m.status === "paused" ? "resume" : "pause"}`,
                        ),
                      m.status === "paused" ? `Resumed ${m.name}` : `Paused ${m.name}`,
                    )
                  }
                  className="text-foreground hover:bg-accent cursor-pointer text-xs font-semibold"
                >
                  {m.status === "paused" ? (
                    <>
                      <Play className="mr-2 size-3.5 text-[#16a34a]" />
                      Resume check
                    </>
                  ) : (
                    <>
                      <Pause className="text-foreground mr-2 size-3.5" />
                      Pause check
                    </>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => {
                    if (confirm(`Delete monitor "${m.name}"? Its check history is kept.`)) {
                      run(() => api("DELETE", `/monitors/${m.id}`), `Deleted monitor ${m.name}`);
                    }
                  }}
                  className="cursor-pointer text-xs font-semibold text-[#dc2626] hover:bg-red-500/15"
                >
                  <Trash2 className="mr-2 size-3.5" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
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
        { label: "Up", value: "up" },
        { label: "Slow", value: "slow" },
        { label: "Down", value: "down" },
        { label: "Paused", value: "paused" },
      ],
    },
  ];

  if (showProjectFilter && projectOptions.length > 0) {
    filters.unshift({
      key: "projectName",
      label: "Project",
      options: projectOptions,
    });
  }

  return (
    <DataTable
      columns={columns}
      data={monitors}
      searchKey="name"
      searchPlaceholder="Filter monitors by name..."
      filters={filters}
      isLoading={isLoading}
      onRowClick={(m) => router.push(`/dashboard/monitors/${m.id}`)}
      emptyTitle="No monitors configured"
      emptyDescription="Create a monitor to start tracking uptime and latency."
      emptyActionLabel="New monitor"
      onEmptyAction={() => router.push("/dashboard/monitors/new")}
    />
  );
}
