"use client";

import { cn } from "@/lib/utils";

export type StatusType =
  | "up"
  | "slow"
  | "down"
  | "paused"
  | "healthy"
  | "degraded"
  | "open"
  | "resolved"
  | "unresolved"
  | "ignored"
  | "sent"
  | "failed"
  | "active"
  | "unverified";

interface StatusBadgeProps {
  status: StatusType | string;
  label?: string;
  variant?: "pill" | "dot";
  className?: string;
}

const statusConfig: Record<
  string,
  { label: string; dotColor: string; bgClass: string; borderClass: string }
> = {
  up: {
    label: "Up",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-[#edf7ed]",
    borderClass: "border-[#bbf7d0]",
  },
  healthy: {
    label: "Healthy",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-[#edf7ed]",
    borderClass: "border-[#bbf7d0]",
  },
  resolved: {
    label: "Resolved",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-[#edf7ed]",
    borderClass: "border-[#bbf7d0]",
  },
  sent: {
    label: "Sent",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-[#edf7ed]",
    borderClass: "border-[#bbf7d0]",
  },
  active: {
    label: "Active",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-[#edf7ed]",
    borderClass: "border-[#bbf7d0]",
  },
  slow: {
    label: "Slow",
    dotColor: "bg-[#d97706]",
    bgClass: "bg-[#fef9c3]",
    borderClass: "border-[#fde047]",
  },
  degraded: {
    label: "Degraded",
    dotColor: "bg-[#d97706]",
    bgClass: "bg-[#fef9c3]",
    borderClass: "border-[#fde047]",
  },
  unverified: {
    label: "Unverified",
    dotColor: "bg-[#d97706]",
    bgClass: "bg-[#fef9c3]",
    borderClass: "border-[#fde047]",
  },
  down: {
    label: "Down",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-[#fee2e2]",
    borderClass: "border-[#fca5a5]",
  },
  open: {
    label: "Open",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-[#fee2e2]",
    borderClass: "border-[#fca5a5]",
  },
  unresolved: {
    label: "Unresolved",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-[#fee2e2]",
    borderClass: "border-[#fca5a5]",
  },
  failed: {
    label: "Failed",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-[#fee2e2]",
    borderClass: "border-[#fca5a5]",
  },
  paused: {
    label: "Paused",
    dotColor: "bg-[#374151]",
    bgClass: "bg-[#f3f4f6]",
    borderClass: "border-[#e5e7eb]",
  },
  ignored: {
    label: "Ignored",
    dotColor: "bg-[#374151]",
    bgClass: "bg-[#f3f4f6]",
    borderClass: "border-[#e5e7eb]",
  },
};

export function StatusBadge({ status, label, variant = "pill", className }: StatusBadgeProps) {
  const normKey = status.toLowerCase();
  const conf = statusConfig[normKey] || {
    label: status,
    dotColor: "bg-[#374151]",
    bgClass: "bg-[#f3f4f6]",
    borderClass: "border-[#e5e7eb]",
  };

  const displayLabel = label || conf.label;

  if (variant === "dot") {
    return (
      <span
        className={cn("inline-flex items-center gap-1.5 text-xs font-medium text-black", className)}
      >
        <span className={cn("size-2 shrink-0 rounded-[1px]", conf.dotColor)} />
        <span>{displayLabel}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold tracking-tight text-black",
        conf.bgClass,
        conf.borderClass,
        className,
      )}
    >
      <span className={cn("size-1.5 shrink-0 rounded-[1px]", conf.dotColor)} />
      <span>{displayLabel}</span>
    </span>
  );
}
