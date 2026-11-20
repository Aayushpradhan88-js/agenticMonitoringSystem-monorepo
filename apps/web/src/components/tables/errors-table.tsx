"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import { ErrorGroup } from "@/types";
import { DataTable } from "./data-table";
import { StatusBadge } from "@/components/shared/status-badge";
import { Users } from "lucide-react";

interface ErrorsTableProps {
  errors: ErrorGroup[];
  isLoading?: boolean;
}

export function ErrorsTable({ errors, isLoading = false }: ErrorsTableProps) {
  const router = useRouter();

  const columns: ColumnDef<ErrorGroup>[] = [
    {
      accessorKey: "message",
      header: "Error message & type",
      cell: ({ row }) => {
        const err = row.original;
        return (
          <div className="flex max-w-[340px] flex-col">
            <span className="text-foreground cursor-pointer truncate text-xs font-bold hover:underline">
              {err.message}
            </span>
            <span className="text-foreground font-mono text-[11px] font-normal">
              {err.exceptionType}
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
      accessorKey: "environment",
      header: "Environment",
      cell: ({ row }) => (
        <span className="border-border bg-muted text-foreground rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase">
          {row.original.environment}
        </span>
      ),
    },
    {
      accessorKey: "occurrences",
      header: "Events",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-bold">
          {row.original.occurrences.toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "usersAffected",
      header: "Users",
      cell: ({ row }) => (
        <span className="text-foreground flex items-center gap-1 text-xs font-semibold">
          <Users className="text-foreground size-3" />
          <span>{row.original.usersAffected}</span>
        </span>
      ),
    },
    {
      accessorKey: "firstSeenAt",
      header: "First seen",
      cell: ({ row }) => {
        const d = new Date(row.original.firstSeenAt);
        return (
          <span className="text-foreground text-xs font-normal whitespace-nowrap">
            {d.toLocaleDateString([], { month: "short", day: "numeric" })}
          </span>
        );
      },
    },
    {
      accessorKey: "lastSeenAt",
      header: "Last seen",
      cell: ({ row }) => {
        const d = new Date(row.original.lastSeenAt);
        return (
          <span className="text-foreground text-xs font-normal whitespace-nowrap">
            {d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <StatusBadge status={row.original.status} variant="pill" />,
    },
  ];

  const filters = [
    {
      key: "status",
      label: "Status",
      options: [
        { label: "Unresolved", value: "unresolved" },
        { label: "Resolved", value: "resolved" },
        { label: "Ignored", value: "ignored" },
      ],
    },
  ];

  return (
    <DataTable
      columns={columns}
      data={errors}
      searchKey="message"
      searchPlaceholder="Search error message..."
      filters={filters}
      isLoading={isLoading}
      onRowClick={(err) => router.push(`/dashboard/errors/${err.id}`)}
      emptyTitle="No errors detected"
      emptyDescription="Zero exceptions captured in your application runtime."
    />
  );
}
