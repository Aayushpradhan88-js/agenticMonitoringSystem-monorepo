"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { Plus, Mail, Send, Hash, Webhook } from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface AlertRulesClientProps {
  initialRules: AlertRule[];
  initialChannels: Channel[];
  logs: AlertLog[];
}

export function AlertRulesClient({ initialRules, initialChannels, logs }: AlertRulesClientProps) {
  const router = useRouter();
  const rules = initialRules;
  const channels = initialChannels;
  const [channelDialogOpen, setChannelDialogOpen] = useState(false);
  const [channelName, setChannelName] = useState("");
  const [channelType, setChannelType] = useState<Channel["type"]>("email");
  const [channelDestination, setChannelDestination] = useState("");
  const [channelSecret, setChannelSecret] = useState("");
  const [testingId, setTestingId] = useState<string | null>(null);

  const toggleRuleEnabled = async (rule: AlertRule) => {
    try {
      await api("PATCH", `/alert-rules/${rule.id}`, { enabled: !rule.enabled });
      toast.success(`Rule '${rule.name}' ${rule.enabled ? "disabled" : "enabled"}`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelName || !channelDestination) {
      toast.error("Please fill in all channel fields");
      return;
    }
    try {
      await api("POST", "/channels", {
        name: channelName,
        type: channelType,
        destination: channelDestination,
        secret: channelType === "webhook" && channelSecret ? channelSecret : undefined,
      });
      setChannelDialogOpen(false);
      setChannelName("");
      setChannelDestination("");
      setChannelSecret("");
      toast.success(`Channel '${channelName}' added. Send a test to verify it.`);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handleTestChannel = async (channel: Channel) => {
    setTestingId(channel.id);
    try {
      await api("POST", `/channels/${channel.id}/test`);
      toast.success(`Test message delivered to '${channel.name}'`);
      router.refresh();
    } catch (err) {
      toast.error(`Test failed: ${errorMessage(err)}`);
    } finally {
      setTestingId(null);
    }
  };

  const ruleColumns: ColumnDef<AlertRule>[] = [
    {
      accessorKey: "name",
      header: "Rule name",
      cell: ({ row }) => <span className="text-xs font-bold text-foreground">{row.original.name}</span>,
    },
    {
      accessorKey: "metric",
      header: "Metric",
      cell: ({ row }) => (
        <span className="rounded-md border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-foreground capitalize">
          {row.original.metric.replace("_", " ")}
        </span>
      ),
    },
    {
      id: "condition",
      header: "Condition",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold text-foreground">
          {row.original.operator} {row.original.threshold} {row.original.unit}
        </span>
      ),
    },
    {
      accessorKey: "durationMinutes",
      header: "For duration",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-foreground">{row.original.durationMinutes} min</span>
      ),
    },
    {
      accessorKey: "cooldownMinutes",
      header: "Cooldown",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-foreground">{row.original.cooldownMinutes} min</span>
      ),
    },
    {
      accessorKey: "channels",
      header: "Channels",
      cell: ({ row }) => (
        <span className="text-xs font-semibold text-foreground">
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
            onClick={() => toggleRuleEnabled(rule)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
              rule.enabled ? "bg-[#16a34a]" : "bg-border"
            }`}
            aria-label="Toggle rule"
          >
            <span
              className={`pointer-events-none inline-block size-4 transform rounded-full bg-card shadow ring-0 transition duration-200 ease-in-out ${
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
            <Mail className="size-3.5 text-foreground" />
          ) : row.original.type === "slack" ? (
            <Hash className="size-3.5 text-[#2563eb]" />
          ) : (
            <Webhook className="size-3.5 text-[#2563eb]" />
          )}
          <span className="text-xs font-bold text-foreground">{row.original.name}</span>
        </div>
      ),
    },
    {
      accessorKey: "type",
      header: "Type",
      cell: ({ row }) => (
        <span className="text-xs font-bold text-foreground uppercase">{row.original.type}</span>
      ),
    },
    {
      accessorKey: "destination",
      header: "Recipient / Destination",
      cell: ({ row }) => (
        <span className="font-mono text-xs font-medium text-foreground">{row.original.destination}</span>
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
      cell: ({ row }) => (
        <Button
          variant="outline"
          size="sm"
          disabled={testingId === row.original.id}
          onClick={() => handleTestChannel(row.original)}
          className="h-7 gap-1 border-border px-2 text-[11px] font-semibold text-foreground hover:bg-accent"
        >
          <Send className="size-3" />
          {testingId === row.original.id ? "Sending..." : "Send test"}
        </Button>
      ),
    },
  ];

  const logColumns: ColumnDef<AlertLog>[] = [
    {
      accessorKey: "timestamp",
      header: "Dispatched time",
      cell: ({ row }) => {
        const d = new Date(row.original.timestamp);
        return (
          <span className="text-xs font-semibold text-foreground">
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
        <span className="text-xs font-bold text-foreground">{row.original.ruleName}</span>
      ),
    },
    {
      accessorKey: "projectName",
      header: "Project",
      cell: ({ row }) => (
        <span className="text-xs font-semibold text-foreground">{row.original.projectName}</span>
      ),
    },
    {
      accessorKey: "channel",
      header: "Delivered to",
      cell: ({ row }) => (
        <span className="text-xs font-medium text-foreground">{row.original.channel}</span>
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
          className="block max-w-[320px] truncate text-xs font-normal text-foreground"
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
        description="Threshold alerting with email, Slack and webhook notifications."
      >
        <Link href="/dashboard/alert-rules/new">
          <Button className="h-8 gap-1.5 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]">
            <Plus className="size-3.5" />
            <span>New rule</span>
          </Button>
        </Link>
      </PageHeader>

      <Tabs defaultValue="rules" className="w-full space-y-5">
        <TabsList className="h-9 rounded-md border border-border bg-muted p-1">
          <TabsTrigger
            value="rules"
            className="rounded-md px-4 py-1 text-xs font-bold text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground"
          >
            Rules ({rules.length})
          </TabsTrigger>
          <TabsTrigger
            value="channels"
            className="rounded-md px-4 py-1 text-xs font-bold text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground"
          >
            Channels ({channels.length})
          </TabsTrigger>
          <TabsTrigger
            value="history"
            className="rounded-md px-4 py-1 text-xs font-bold text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground"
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
              className="h-8 gap-1.5 rounded-md border-border text-xs font-semibold text-foreground hover:bg-accent"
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
            emptyDescription="Add an email address, Slack webhook or webhook URL to receive outage alerts."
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
        <DialogContent className="rounded-md border border-border bg-card p-6 shadow-none sm:max-w-[420px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-left text-base font-bold text-foreground">
              Add notification channel
            </DialogTitle>
            <DialogDescription className="text-left text-xs font-normal text-foreground">
              Send notifications when alert thresholds are breached.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAddChannel} className="mt-2 space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Channel name</label>
              <Input
                placeholder="e.g. SRE Urgent Alerts"
                value={channelName}
                onChange={(e) => setChannelName(e.target.value)}
                className="h-8 rounded-md border-border text-xs font-medium text-foreground placeholder:text-foreground"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Channel type</label>
              <Select
                value={channelType}
                onValueChange={(val) => {
                  if (val) setChannelType(val as Channel["type"]);
                }}
              >
                <SelectTrigger className="h-8 rounded-md border-border bg-card text-xs font-medium text-foreground">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md border-border bg-card text-xs text-foreground shadow-none">
                  <SelectItem value="email" className="text-xs font-medium text-foreground">
                    Email address
                  </SelectItem>
                  <SelectItem value="slack" className="text-xs font-medium text-foreground">
                    Slack incoming webhook
                  </SelectItem>
                  <SelectItem value="webhook" className="text-xs font-medium text-foreground">
                    Webhook (JSON POST)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Destination</label>
              <Input
                placeholder={
                  channelType === "email"
                    ? "devops@company.org, lead@company.org"
                    : channelType === "slack"
                      ? "https://hooks.slack.com/services/..."
                      : "https://example.com/hooks/incidents"
                }
                value={channelDestination}
                onChange={(e) => setChannelDestination(e.target.value)}
                className="h-8 rounded-md border-border font-mono text-xs font-medium text-foreground placeholder:text-foreground"
                required
              />
            </div>

            {channelType === "webhook" && (
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-foreground">Signing secret (optional)</label>
                <Input
                  placeholder="Used for the X-DP-Signature header"
                  value={channelSecret}
                  onChange={(e) => setChannelSecret(e.target.value)}
                  className="h-8 rounded-md border-border font-mono text-xs font-medium text-foreground placeholder:text-foreground"
                />
              </div>
            )}

            <DialogFooter className="mt-4 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setChannelDialogOpen(false)}
                className="h-8 rounded-md border-border text-xs font-semibold text-foreground hover:bg-accent"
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
