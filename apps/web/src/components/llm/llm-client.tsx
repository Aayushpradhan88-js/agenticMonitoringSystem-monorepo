"use client";

import React from "react";
import { ColumnDef } from "@tanstack/react-table";
import { BrainCircuit, Coins, Timer, AlertTriangle } from "lucide-react";
import { LLMCall, LLMModelUsage, LLMUsage } from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { DataTable } from "@/components/tables/data-table";
import { CopyButton } from "@/components/shared/copy-button";

const num = (n: number | null | undefined) => (n == null ? "–" : n.toLocaleString());

export function LLMClient({ usage }: { usage: LLMUsage }) {
  const calls = usage.models.reduce((s, m) => s + m.calls, 0);
  const tokens = usage.models.reduce((s, m) => s + m.inputTokens + m.outputTokens, 0);
  const errors = usage.models.reduce((s, m) => s + (m.calls * m.errorRate) / 100, 0);
  const slowestP95 = usage.models.reduce((s, m) => Math.max(s, m.p95Ms), 0);

  const modelColumns: ColumnDef<LLMModelUsage>[] = [
    {
      accessorKey: "model",
      header: "Model",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-foreground font-mono text-xs font-bold">{row.original.model}</span>
          <span className="text-foreground text-[11px] font-medium">
            {row.original.system || "unknown provider"} · {row.original.projectName}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "calls",
      header: "Calls",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold">{num(row.original.calls)}</span>
      ),
    },
    {
      accessorKey: "inputTokens",
      header: "Input tokens",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">{num(row.original.inputTokens)}</span>
      ),
    },
    {
      accessorKey: "outputTokens",
      header: "Output tokens",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">
          {num(row.original.outputTokens)}
        </span>
      ),
    },
    {
      accessorKey: "avgMs",
      header: "Avg latency",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">{row.original.avgMs} ms</span>
      ),
    },
    {
      accessorKey: "p95Ms",
      header: "P95",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-[#d97706]">{row.original.p95Ms} ms</span>
      ),
    },
    {
      accessorKey: "errorRate",
      header: "Error %",
      cell: ({ row }) => (
        <span
          className={`text-xs font-bold ${row.original.errorRate > 0 ? "text-[#dc2626]" : "text-foreground"}`}
        >
          {row.original.errorRate}%
        </span>
      ),
    },
  ];

  const callColumns: ColumnDef<LLMCall>[] = [
    {
      accessorKey: "timestamp",
      header: "Time",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-semibold">
          {new Date(row.original.timestamp).toLocaleString()}
        </span>
      ),
    },
    {
      accessorKey: "model",
      header: "Model",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-foreground font-mono text-xs font-bold">{row.original.model}</span>
          <span className="text-foreground text-[11px] font-medium">
            {row.original.operation || "call"} · {row.original.service}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "durationMs",
      header: "Latency",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">{row.original.durationMs} ms</span>
      ),
    },
    {
      id: "tokens",
      header: "Tokens in / out",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">
          {num(row.original.inputTokens)} / {num(row.original.outputTokens)}
        </span>
      ),
    },
    {
      accessorKey: "error",
      header: "Status",
      cell: ({ row }) => (
        <span
          className={`text-xs font-bold ${row.original.error ? "text-[#dc2626]" : "text-[#16a34a]"}`}
        >
          {row.original.error ? "Error" : "OK"}
        </span>
      ),
    },
    {
      accessorKey: "traceId",
      header: "Trace",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <span className="text-foreground font-mono text-[11px]">
            {row.original.traceId.slice(0, 12)}…
          </span>
          <CopyButton value={row.original.traceId} size="xs" />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="LLM & Agents"
        description="Model calls reported through OpenTelemetry GenAI spans: usage, latency and failures per model."
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="LLM calls"
          value={num(calls)}
          icon={<BrainCircuit className="text-foreground size-4" />}
        />
        <StatCard
          label="Tokens"
          value={num(tokens)}
          description="Input + output"
          icon={<Coins className="text-foreground size-4" />}
        />
        <StatCard
          label="Slowest model P95"
          value={`${Math.round(slowestP95)} ms`}
          statusColor={slowestP95 > 10000 ? "amber" : "neutral"}
          icon={<Timer className="text-foreground size-4" />}
        />
        <StatCard
          label="Failed calls"
          value={num(Math.round(errors))}
          statusColor={errors > 0 ? "red" : "green"}
          icon={<AlertTriangle className="text-foreground size-4" />}
        />
      </div>

      <div className="space-y-3">
        <h3 className="text-foreground text-sm font-bold tracking-tight">Usage by model</h3>
        <DataTable
          columns={modelColumns}
          data={usage.models}
          searchKey="model"
          searchPlaceholder="Filter by model..."
          emptyTitle="No LLM calls recorded"
          emptyDescription="Wrap model calls with withLLMSpan / llm_span / StartLLMSpan from the DP SDKs to see them here."
        />
      </div>

      <div className="space-y-3">
        <h3 className="text-foreground text-sm font-bold tracking-tight">Latest calls</h3>
        <DataTable
          columns={callColumns}
          data={usage.calls}
          searchKey="model"
          searchPlaceholder="Filter by model..."
          emptyTitle="No LLM calls recorded"
          emptyDescription="Calls from the selected time range will be listed here."
        />
      </div>
    </div>
  );
}
