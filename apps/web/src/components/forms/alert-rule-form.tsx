"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Project, Channel, AlertMetric, AlertOperator } from "@/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowLeft, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";
import Link from "next/link";

const ruleSchema = z.object({
  name: z.string().min(2, "Rule name must be at least 2 characters"),
  projectId: z.string().min(1, "Please choose target project"),
  metric: z.enum(["downtime", "p95_response_time", "slow_query", "error_spike", "ssl_expiry"]),
  operator: z.enum([">", ">=", "<", "=="]),
  threshold: z.number().min(0, "Threshold must be non-negative"),
  unit: z.string().min(1, "Unit required"),
  durationMinutes: z.number().min(0, "Duration cannot be negative"),
  cooldownMinutes: z.number().min(1, "Cooldown must be at least 1 min"),
  channels: z.array(z.string()).min(1, "Select at least one notification channel"),
  enabled: z.boolean(),
});

type RuleFormValues = z.infer<typeof ruleSchema>;

interface AlertRuleFormProps {
  projects: Project[];
  channels: Channel[];
}

export function AlertRuleForm({ projects, channels }: AlertRuleFormProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<RuleFormValues>({
    resolver: zodResolver(ruleSchema),
    defaultValues: {
      name: "",
      projectId: "all",
      metric: "downtime",
      operator: "==",
      threshold: 1,
      unit: "failed check",
      durationMinutes: 1,
      cooldownMinutes: 15,
      channels: [channels[0]?.id || ""],
      enabled: true,
    },
  });

  const selectedProjectId = watch("projectId");
  const selectedMetric = watch("metric");
  const selectedOperator = watch("operator");
  const selectedChannels = watch("channels") || [];
  const isEnabled = watch("enabled");

  const handleMetricChange = (metric: AlertMetric) => {
    setValue("metric", metric);
    if (metric === "downtime") {
      setValue("operator", "==");
      setValue("threshold", 1);
      setValue("unit", "failed probe");
    } else if (metric === "p95_response_time") {
      setValue("operator", ">");
      setValue("threshold", 500);
      setValue("unit", "ms");
    } else if (metric === "slow_query") {
      setValue("operator", ">");
      setValue("threshold", 600);
      setValue("unit", "ms");
    } else if (metric === "error_spike") {
      setValue("operator", ">");
      setValue("threshold", 10);
      setValue("unit", "errors");
    } else if (metric === "ssl_expiry") {
      setValue("operator", "<");
      setValue("threshold", 14);
      setValue("unit", "days");
    }
  };

  const toggleChannel = (channelId: string) => {
    const current = new Set(selectedChannels);
    if (current.has(channelId)) {
      current.delete(channelId);
    } else {
      current.add(channelId);
    }
    setValue("channels", Array.from(current));
  };

  const onSubmit = async (values: RuleFormValues) => {
    setIsSubmitting(true);
    try {
      await api("POST", "/alert-rules", { ...values, channels: values.channels.filter(Boolean) });
      toast.success(`Alert rule '${values.name}' created`);
      router.push("/dashboard/alert-rules");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="max-w-3xl space-y-6">
      <div>
        <Link href="/dashboard/alert-rules">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-border text-foreground hover:bg-accent h-8 gap-1 rounded-md px-2.5 text-xs font-semibold"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to alert rules</span>
          </Button>
        </Link>
      </div>

      <div className="border-border bg-card space-y-5 rounded-md border p-6">
        <h2 className="border-border text-foreground border-b pb-3 text-base font-bold">
          Rule specification
        </h2>

        {/* Rule Name and Project */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Rule name</label>
            <Input
              {...register("name")}
              placeholder="e.g. Critical API Latency Spike"
              className={`border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium ${
                errors.name ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.name && (
              <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.name.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Target project</label>
            <Select
              value={selectedProjectId}
              onValueChange={(val) => {
                if (val) setValue("projectId", val);
              }}
            >
              <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-medium">
                <SelectValue placeholder="All projects" />
              </SelectTrigger>
              <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
                <SelectItem value="all" className="text-foreground text-xs font-medium">
                  All projects (global)
                </SelectItem>
                {projects.map((p) => (
                  <SelectItem
                    key={p.id}
                    value={p.id}
                    className="text-foreground text-xs font-medium"
                  >
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Metric selection */}
        <div className="space-y-1.5">
          <label className="text-foreground text-xs font-bold">Metric to monitor</label>
          <Select
            value={selectedMetric}
            onValueChange={(val) => {
              if (val) handleMetricChange(val as AlertMetric);
            }}
          >
            <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-bold">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
              <SelectItem value="downtime" className="text-foreground text-xs font-medium">
                Downtime (failed check)
              </SelectItem>
              <SelectItem value="p95_response_time" className="text-foreground text-xs font-medium">
                API p95 response time (latency)
              </SelectItem>
              <SelectItem value="slow_query" className="text-foreground text-xs font-medium">
                Slow database query
              </SelectItem>
              <SelectItem value="error_spike" className="text-foreground text-xs font-medium">
                Error spike (HTTP 5xx / exceptions)
              </SelectItem>
              <SelectItem value="ssl_expiry" className="text-foreground text-xs font-medium">
                SSL certificate expiry
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Operator, Threshold, Unit */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Operator</label>
            <Select
              value={selectedOperator}
              onValueChange={(val) => {
                if (val) setValue("operator", val as AlertOperator);
              }}
            >
              <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-bold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
                <SelectItem value=">" className="text-foreground text-xs font-bold">
                  Greater than (&gt;)
                </SelectItem>
                <SelectItem value=">=" className="text-foreground text-xs font-bold">
                  Greater or equal (&gt;=)
                </SelectItem>
                <SelectItem value="<" className="text-foreground text-xs font-bold">
                  Less than (&lt;)
                </SelectItem>
                <SelectItem value="==" className="text-foreground text-xs font-bold">
                  Equals (==)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Threshold value</label>
            <Input
              type="number"
              {...register("threshold", { valueAsNumber: true })}
              className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Unit</label>
            <Input
              {...register("unit")}
              className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
            />
          </div>
        </div>

        {/* Duration and Cooldown */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">
              For duration (consecutive minutes)
            </label>
            <Input
              type="number"
              {...register("durationMinutes", { valueAsNumber: true })}
              placeholder="1"
              className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">
              Notification cooldown (minutes)
            </label>
            <Input
              type="number"
              {...register("cooldownMinutes", { valueAsNumber: true })}
              placeholder="15"
              className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
            />
          </div>
        </div>

        {/* Channels multi-select */}
        <div className="border-border space-y-2 border-t pt-2">
          <label className="text-foreground text-xs font-bold">
            Dispatch notification channels
          </label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {channels.map((chan) => {
              const isSelected = selectedChannels.includes(chan.id);
              return (
                <button
                  type="button"
                  key={chan.id}
                  onClick={() => toggleChannel(chan.id)}
                  className={`flex cursor-pointer items-center justify-between rounded-md border p-3 text-left transition-colors ${
                    isSelected
                      ? "border-[#16a34a] bg-green-600/15"
                      : "border-border bg-card hover:bg-muted"
                  }`}
                >
                  <div className="space-y-0.5">
                    <span className="text-foreground block text-xs font-bold">{chan.name}</span>
                    <span className="text-foreground font-mono text-[11px] font-normal">
                      {chan.destination}
                    </span>
                  </div>
                  <span
                    className={`flex size-4 items-center justify-center rounded-sm border text-[11px] font-bold ${
                      isSelected
                        ? "border-[#16a34a] bg-[#16a34a] text-white"
                        : "border-border bg-card"
                    }`}
                  >
                    {isSelected ? "✓" : ""}
                  </span>
                </button>
              );
            })}
          </div>
          {errors.channels && (
            <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
              <AlertCircle className="size-3 text-[#dc2626]" />
              <span>{errors.channels.message}</span>
            </div>
          )}
        </div>

        {/* Enabled switch */}
        <div className="border-border flex items-center justify-between border-t pt-2">
          <div>
            <span className="text-foreground block text-xs font-bold">Rule enabled status</span>
            <span className="text-foreground text-[11px] font-normal">
              If enabled, incidents will trigger immediately when condition is met.
            </span>
          </div>

          <button
            type="button"
            onClick={() => setValue("enabled", !isEnabled)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none ${
              isEnabled ? "bg-[#16a34a]" : "bg-border"
            }`}
            aria-label="Toggle rule enabled"
          >
            <span
              className={`bg-card pointer-events-none inline-block size-4 transform rounded-full shadow ring-0 transition duration-200 ease-in-out ${
                isEnabled ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        <Link href="/dashboard/alert-rules">
          <Button
            type="button"
            variant="outline"
            className="border-border text-foreground hover:bg-accent h-8 rounded-md text-xs font-semibold"
          >
            Cancel
          </Button>
        </Link>
        <Button
          type="submit"
          disabled={isSubmitting}
          className="h-8 rounded-md bg-[#16a34a] px-5 text-xs font-bold text-white hover:bg-[#15803d]"
        >
          {isSubmitting ? "Saving rule..." : "Create alert rule"}
        </Button>
      </div>
    </form>
  );
}
