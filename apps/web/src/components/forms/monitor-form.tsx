"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Project, AlertRule, Monitor } from "@/types";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, ArrowLeft, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";
import Link from "next/link";

const monitorSchema = z.object({
  name: z.string().min(2, "Monitor name must be at least 2 characters"),
  projectId: z.string().min(1, "Please select a project"),
  url: z.string().url("Must be a valid HTTP or HTTPS URL"),
  method: z.enum(["GET", "POST", "PUT", "HEAD"]),
  intervalMinutes: z.coerce.number().refine((val) => [1, 5, 10, 30].includes(val), {
    message: "Interval must be 1, 5, 10, or 30 minutes",
  }),
  timeoutSeconds: z.coerce.number().min(1).max(60),
  expectedStatusCode: z.coerce.number().min(100).max(599),
  keyword: z.string().optional(),
  headers: z.array(
    z.object({
      key: z.string(),
      value: z.string(),
    }),
  ),
  alertRuleId: z.string().optional(),
});

// z.coerce fields accept any input and output numbers, so the form needs both types.
type MonitorFormInput = z.input<typeof monitorSchema>;
type MonitorFormValues = z.output<typeof monitorSchema>;

interface MonitorFormProps {
  initialData?: Monitor | null;
  projects: Project[];
  alertRules: AlertRule[];
  isEditing?: boolean;
}

export function MonitorForm({
  initialData,
  projects,
  alertRules,
  isEditing = false,
}: MonitorFormProps) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<MonitorFormInput, unknown, MonitorFormValues>({
    resolver: zodResolver(monitorSchema),
    defaultValues: {
      name: initialData?.name || "",
      projectId: initialData?.projectId || projects[0]?.id || "",
      url: initialData?.url || "https://",
      method: initialData?.method || "GET",
      intervalMinutes: initialData?.intervalMinutes || 1,
      timeoutSeconds: initialData?.timeoutSeconds || 10,
      expectedStatusCode: initialData?.expectedStatusCode || 200,
      keyword: initialData?.keyword || "",
      headers: initialData?.headers?.length ? initialData.headers : [{ key: "", value: "" }],
      alertRuleId: initialData?.alertRuleId || alertRules[0]?.id || "",
    },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: "headers",
  });

  const selectedProjectId = watch("projectId");
  const selectedMethod = watch("method");
  const selectedInterval = watch("intervalMinutes");
  const selectedAlertRule = watch("alertRuleId");

  const onSubmit = async (values: MonitorFormValues) => {
    setIsSubmitting(true);
    const body = {
      ...values,
      keyword: values.keyword?.trim() || undefined,
      headers: values.headers.filter((h) => h.key.trim() !== ""),
    };
    try {
      if (isEditing && initialData) {
        await api("PATCH", `/monitors/${initialData.id}`, body);
      } else {
        await api("POST", "/monitors", body);
      }
      toast.success(
        isEditing
          ? `Monitor '${values.name}' updated successfully`
          : `Monitor '${values.name}' created and queued for first probe`,
      );
      router.push("/dashboard/monitors");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="max-w-3xl space-y-6">
      <div className="flex items-center gap-3 pb-2">
        <Link href="/dashboard/monitors">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="border-border text-foreground hover:bg-accent h-8 gap-1 rounded-md px-2.5 text-xs font-semibold"
          >
            <ArrowLeft className="size-3.5" />
            <span>Back to monitors</span>
          </Button>
        </Link>
      </div>

      <div className="border-border bg-card space-y-5 rounded-md border p-6">
        <h2 className="border-border text-foreground border-b pb-3 text-base font-bold">
          {isEditing ? "Edit monitor configuration" : "General configuration"}
        </h2>

        {/* Name and Project */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Monitor name</label>
            <Input
              {...register("name")}
              placeholder="e.g. Auth Gateway Health"
              className={`border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium focus-visible:ring-1 focus-visible:ring-[#16a34a] ${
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
              onValueChange={(val: string | null) => {
                if (val) setValue("projectId", val);
              }}
            >
              <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-medium">
                <SelectValue placeholder="Select project" />
              </SelectTrigger>
              <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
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
            {errors.projectId && (
              <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.projectId.message}</span>
              </div>
            )}
          </div>
        </div>

        {/* URL and Method */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="space-y-1.5 md:col-span-1">
            <label className="text-foreground text-xs font-bold">HTTP method</label>
            <Select
              value={selectedMethod}
              onValueChange={(val: string | null) => {
                if (val) setValue("method", val as "GET" | "POST" | "PUT" | "HEAD");
              }}
            >
              <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-bold">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
                {["GET", "POST", "PUT", "HEAD"].map((m) => (
                  <SelectItem key={m} value={m} className="text-foreground text-xs font-bold">
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5 md:col-span-3">
            <label className="text-foreground text-xs font-bold">Target URL endpoint</label>
            <Input
              {...register("url")}
              placeholder="https://api.yourdomain.com/health"
              className={`border-border text-foreground placeholder:text-foreground h-8 rounded-md font-mono text-xs font-medium focus-visible:ring-1 focus-visible:ring-[#16a34a] ${
                errors.url ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.url && (
              <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.url.message}</span>
              </div>
            )}
          </div>
        </div>

        {/* Interval, Timeout and Expected Status Code */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Check interval</label>
            <Select
              value={String(selectedInterval)}
              onValueChange={(val: string | null) => {
                if (val) setValue("intervalMinutes", Number(val) as 1 | 5 | 10 | 30);
              }}
            >
              <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-medium">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
                <SelectItem value="1" className="text-foreground text-xs font-medium">
                  Every 1 minute
                </SelectItem>
                <SelectItem value="5" className="text-foreground text-xs font-medium">
                  Every 5 minutes
                </SelectItem>
                <SelectItem value="10" className="text-foreground text-xs font-medium">
                  Every 10 minutes
                </SelectItem>
                <SelectItem value="30" className="text-foreground text-xs font-medium">
                  Every 30 minutes
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Timeout (seconds)</label>
            <Input
              type="number"
              {...register("timeoutSeconds")}
              placeholder="10"
              className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-foreground text-xs font-bold">Expected status code</label>
            <Input
              type="number"
              {...register("expectedStatusCode")}
              placeholder="200"
              className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
            />
          </div>
        </div>

        {/* Keyword to look for */}
        <div className="space-y-1.5">
          <label className="text-foreground text-xs font-bold">
            Keyword to look for in response (optional)
          </label>
          <Input
            {...register("keyword")}
            placeholder='e.g. "status":"ok" or healthy'
            className="border-border text-foreground placeholder:text-foreground h-8 rounded-md font-mono text-xs font-medium"
          />
          <p className="text-foreground text-[11px] font-normal">
            If specified, probe will flag check as failed if response body does not contain this
            token.
          </p>
        </div>

        {/* Custom Request Headers */}
        <div className="border-border space-y-3 border-t pt-2">
          <div className="flex items-center justify-between">
            <label className="text-foreground text-xs font-bold">Request headers</label>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => append({ key: "", value: "" })}
              className="border-border text-foreground hover:bg-accent h-7 gap-1 text-xs font-semibold"
            >
              <Plus className="text-foreground size-3" />
              <span>Add header</span>
            </Button>
          </div>

          <div className="space-y-2">
            {fields.map((field, index) => (
              <div key={field.id} className="flex items-center gap-2">
                <Input
                  {...register(`headers.${index}.key` as const)}
                  placeholder="Header (e.g. Authorization)"
                  className="border-border text-foreground placeholder:text-foreground h-8 flex-1 rounded-md font-mono text-xs font-medium"
                />
                <Input
                  {...register(`headers.${index}.value` as const)}
                  placeholder="Value (e.g. Bearer token)"
                  className="border-border text-foreground placeholder:text-foreground h-8 flex-1 rounded-md font-mono text-xs font-medium"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => remove(index)}
                  disabled={fields.length <= 1}
                  className="text-foreground size-8 p-0 hover:bg-red-500/15 hover:text-[#dc2626] disabled:opacity-30"
                >
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </div>

        {/* Alert Rule Selection */}
        <div className="border-border space-y-1.5 border-t pt-2">
          <label className="text-foreground text-xs font-bold">Alert rule policy</label>
          <Select
            value={selectedAlertRule}
            onValueChange={(val: string | null) => {
              if (val) setValue("alertRuleId", val);
            }}
          >
            <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-medium">
              <SelectValue placeholder="Select alert rule" />
            </SelectTrigger>
            <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
              {alertRules.map((rule) => (
                <SelectItem
                  key={rule.id}
                  value={rule.id}
                  className="text-foreground text-xs font-medium"
                >
                  {rule.name} ({rule.metric})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        <Link href="/dashboard/monitors">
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
          {isSubmitting ? "Saving..." : isEditing ? "Save changes" : "Create monitor"}
        </Button>
      </div>
    </form>
  );
}
