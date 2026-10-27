"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertRule, Channel, AlertLog } from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Mail, Send } from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";

interface AlertRulesClientProps {
  initialRules: AlertRule[];
  initialChannels: Channel[];
  logs: AlertLog[];
}

export function AlertRulesClient({ initialRules, initialChannels, logs }: AlertRulesClientProps) {
  const [rules, setRules] = useState(initialRules);
  const [channels, setChannels] = useState(initialChannels);
  const [channelDialogOpen, setChannelDialogOpen] = useState(false);
  const [channelName, setChannelName] = useState("");
  const [channelType, setChannelType] = useState<"email" | "telegram">("email");
  const [channelDestination, setChannelDestination] = useState("");

  const toggleRuleEnabled = (ruleId: string) => {
    setRules((prev) =>
      prev.map((r) => {
        if (r.id === ruleId) {
          const next = !r.enabled;
          toast.success(`Rule '${r.name}' ${next ? "enabled" : "disabled"}`);
          return { ...r, enabled: next };
        }
        return r;
      }),
    );
  };

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelName || !channelDestination) {
      toast.error("Please fill in all channel fields");
      return;
    }

    const newChan: Channel = {
      id: `chan_${Date.now()}`,
      orgId: "org_dp_01",
      name: channelName,
      type: channelType,
      destination: channelDestination,
      status: "active",
      createdAt: new Date().toISOString(),
    };

    setChannels((prev) => [newChan, ...prev]);
    setChannelDialogOpen(false);
    setChannelName("");
    setChannelDestination("");
    toast.success(`Notification channel '${newChan.name}' registered`);
  };

  const ruleColumns: ColumnDef<AlertRule>[] = [
    {
      accessorKey: "name",
      header: "Rule name",
      cell: ({ row }) => <span className="text-xs font-bold text-black">{row.original.name}</span>,
    },
    {
      accessorKey: "metric",
      header: "Metric",
      cell: ({ row }) => (
        <span className="rounded-md border border-[#dde5dd] bg-[#f7faf7] px-2 py-0.5 text-xs font-semibold text-black capitalize">
          {row.original.metric.replace("_", " ")}
        </span>
      ),
    },
    {
      id: "condition",
      header: "Condition",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold text-black">
          {row.original.operator} {row.original.threshold} {row.original.unit}
        </span>
      ),
    },
    {
      accessorKey: "durationMinutes",
      header: "For duration",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-black">{row.original.durationMinutes} min</span>
      ),
    },
    {
      accessorKey: "cooldownMinutes",
      header: "Cooldown",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-black">{row.original.cooldownMinutes} min</span>
      ),
    },
    {
      accessorKey: "channels",
      header: "Channels",
      cell: ({ row }) => (
        <span className="text-xs font-semibold text-black">
          {row.original.channels.length} destination(s)
        </span>
      ),
    },
    {
      accessorKey: "enabled",
      header: "Enabled",
      cell: ({ row }) => {
        const rule = row.original;
        return (
          <button
            type="button"
            onClick={() => toggleRuleEnabled(rule.id)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
              rule.enabled ? "bg-[#16a34a]" : "bg-[#dde5dd]"
            }`}
            aria-label="Toggle rule"
          >
            <span
              className={`pointer-events-none inline-block size-4 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                rule.enabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        );
      },
    },
  ];

  const channelColumns: ColumnDef<Channel>[] = [
    {
      accessorKey: "name",
      header: "Channel name",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          {row.original.type === "email" ? (
            <Mail className="size-3.5 text-black" />
          ) : (
            <Send className="size-3.5 text-[#2563eb]" />
          )}
          <span className="text-xs font-bold text-black">{row.original.name}</span>
        </div>
      ),
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-black uppercase">{row.original.type}</span>
      ),
    },
    {
      accessorKey: "destination",
      header: "Recipient / Destination",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-medium text-black">{row.original.destination}</span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <StatusBadge status={row.original.status} variant="pill" />,
    },
  ];

  const logColumns: ColumnDef<AlertLog>[] = [
    {
      accessorKey: "timestamp",
      header: "Dispatched time",
      cell: ({ row }) => {
        const d = new Date(row.original.timestamp);
        return (
          <span className="text-xs font-semibold text-black">
            {d.toLocaleDateString([], { month: "short", day: "numeric" })}{" "}
            {d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        );
      },
    },
    {
      accessorKey: "ruleName",
      header: "Triggered rule",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-black">{row.original.ruleName}</span>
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
      accessorKey: "channel",
      header: "Delivered to",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-black">{row.original.channel}</span>
      ),
    },
    {
      accessorKey: "deliveryStatus",
      header: "Delivery",
      cell: ({ row }) => <StatusBadge status={row.original.deliveryStatus} variant="pill" />,
    },
    {
      accessorKey: "message",
      header: "Alert payload message",
      cell: ({ row }) => (
        <span
          className="block max-w-[320px] truncate text-xs font-normal text-black"
          title={row.original.message}
        >
          {row.original.message}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Alert Policies & Channels"
        description="Threshold alerting, team escalation rules, Telegram & email integration."
      >
        <Link href="/dashboard/alert-rules/new">
          <Button className="h-8 gap-1.5 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]">
            <Plus className="size-3.5" />
            <span>New rule</span>
          </Button>
        </Link>
      </PageHeader>

      <Tabs defaultValue="rules" className="w-full space-y-5">
        <TabsList className="h-9 rounded-md border border-[#dde5dd] bg-[#f7faf7] p-1">
          <TabsTrigger
            value="rules"
            className="rounded-md px-4 py-1 text-xs font-bold text-black data-[state=active]:bg-white data-[state=active]:text-black"
          >
            Rules ({rules.length})
          </TabsTrigger>
          <TabsTrigger
            value="channels"
            className="rounded-md px-4 py-1 text-xs font-bold text-black data-[state=active]:bg-white data-[state=active]:text-black"
          >
            Channels ({channels.length})
          </TabsTrigger>
          <TabsTrigger
            value="history"
            className="rounded-md px-4 py-1 text-xs font-bold text-black data-[state=active]:bg-white data-[state=active]:text-black"
          >
            History ({logs.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="rules" className="space-y-4">
          <DataTable
            columns={ruleColumns}
            data={rules}
            searchKey="name"
            searchPlaceholder="Filter rules..."
            emptyTitle="No alert rules"
            emptyDescription="Create alert policies to receive real-time notices on incidents."
            emptyActionLabel="New rule"
            onEmptyAction={() => {}}
          />
        </TabsContent>

        <TabsContent value="channels" className="space-y-4">
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setChannelDialogOpen(true)}
              className="h-8 gap-1.5 rounded-md border-[#dde5dd] text-xs font-semibold text-black hover:bg-[#edf4ed]"
            >
              <Plus className="size-3.5" />
              <span>Add channel</span>
            </Button>
          </div>

          <DataTable
            columns={channelColumns}
            data={channels}
            searchKey="name"
            searchPlaceholder="Filter channels..."
            emptyTitle="No notification channels"
            emptyDescription="Add an email address or Telegram bot to receive outage alerts."
          />
        </TabsContent>

        <TabsContent value="history" className="space-y-4">
          <DataTable
            columns={logColumns}
            data={logs}
            searchKey="ruleName"
            searchPlaceholder="Filter alert history..."
            emptyTitle="No alerts sent"
            emptyDescription="No alert broadcasts have been dispatched."
          />
        </TabsContent>
      </Tabs>

      {/* Add Channel Dialog */}
      <Dialog open={channelDialogOpen} onOpenChange={setChannelDialogOpen}>
        <DialogContent className="rounded-md border border-[#dde5dd] bg-white p-6 shadow-none sm:max-w-[420px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-left text-base font-bold text-black">
              Add notification channel
            </DialogTitle>
            <DialogDescription className="text-left text-xs font-normal text-black">
              Send notifications when alert thresholds are breached.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddChannel} className="mt-2 space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-black">Channel name</label>
              <Input
                placeholder="e.g. SRE Urgent Alerts"
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
                className="h-8 rounded-md border-[#dde5dd] text-xs font-medium text-black placeholder:text-black"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-black">Channel type</label>
              <Select
                value={channelType}
                onValueChange={(val) => {
                  if (val) setChannelType(val as Channel["type"]);
                }}
              >
                <SelectTrigger className="h-8 rounded-md border-[#dde5dd] bg-white text-xs font-medium text-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md border-[#dde5dd] bg-white text-xs text-black shadow-none">
                  <SelectItem value="email" className="text-xs font-medium text-black">
                    Email address
                  </SelectItem>
                  <SelectItem value="telegram" className="text-xs font-medium text-black">
                    Telegram bot / chat ID
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-black">Destination</label>
              <Input
                placeholder={
                  channelType === "email" ? "devops@company.org" : "@my_incident_bot or chat_id"
                }
                value={channelDestination}
                onChange={(e) => setChannelDestination(e.target.value)}
                className="h-8 rounded-md border-[#dde5dd] font-mono text-xs font-medium text-black placeholder:text-black"
                required
              />
            </div>

            <DialogFooter className="mt-4 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setChannelDialogOpen(false)}
                className="h-8 rounded-md border-[#dde5dd] text-xs font-semibold text-black hover:bg-[#edf4ed]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-8 rounded-md bg-[#16a34a] px-4 text-xs font-bold text-white hover:bg-[#15803d]"
              >
                Save channel
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
