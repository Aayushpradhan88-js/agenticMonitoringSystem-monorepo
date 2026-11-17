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
            <span className="cursor-pointer truncate text-xs font-bold text-foreground hover:underline">
              {err.message}
            </span>
            <span className="font-mono text-[11px] font-normal text-foreground">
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
        <span className="text-xs font-semibold text-foreground">{row.original.projectName}</span>
      ),
    },
    {
      accessorKey: "environment",
      header: "Environment",
      cell: ({ row }) => (
        <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground uppercase">
          {row.original.environment}
        </span>
      ),
    },
    {
      accessorKey: "occurrences",
      header: "Events",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-foreground">
          {row.original.occurrences.toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "usersAffected",
      header: "Users",
      cell: ({ row }) => (
        <span className="flex items-center gap-1 text-xs font-semibold text-foreground">
          <Users className="size-3 text-foreground" />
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
          <span className="text-xs font-normal whitespace-nowrap text-foreground">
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
          <span className="text-xs font-normal whitespace-nowrap text-foreground">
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
