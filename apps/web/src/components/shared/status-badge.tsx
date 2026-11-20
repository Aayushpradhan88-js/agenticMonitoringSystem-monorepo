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
    bgClass: "bg-green-600/15",
    borderClass: "border-green-600/40",
  },
  healthy: {
    label: "Healthy",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-green-600/15",
    borderClass: "border-green-600/40",
  },
  resolved: {
    label: "Resolved",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-green-600/15",
    borderClass: "border-green-600/40",
  },
  sent: {
    label: "Sent",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-green-600/15",
    borderClass: "border-green-600/40",
  },
  active: {
    label: "Active",
    dotColor: "bg-[#16a34a]",
    bgClass: "bg-green-600/15",
    borderClass: "border-green-600/40",
  },
  slow: {
    label: "Slow",
    dotColor: "bg-[#d97706]",
    bgClass: "bg-yellow-400/20",
    borderClass: "border-yellow-500/50",
  },
  degraded: {
    label: "Degraded",
    dotColor: "bg-[#d97706]",
    bgClass: "bg-yellow-400/20",
    borderClass: "border-yellow-500/50",
  },
  unverified: {
    label: "Unverified",
    dotColor: "bg-[#d97706]",
    bgClass: "bg-yellow-400/20",
    borderClass: "border-yellow-500/50",
  },
  down: {
    label: "Down",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-red-500/15",
    borderClass: "border-red-500/40",
  },
  open: {
    label: "Open",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-red-500/15",
    borderClass: "border-red-500/40",
  },
  unresolved: {
    label: "Unresolved",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-red-500/15",
    borderClass: "border-red-500/40",
  },
  failed: {
    label: "Failed",
    dotColor: "bg-[#dc2626]",
    bgClass: "bg-red-500/15",
    borderClass: "border-red-500/40",
  },
  paused: {
    label: "Paused",
    dotColor: "bg-neutral-500",
    bgClass: "bg-muted",
    borderClass: "border-border",
  },
  ignored: {
    label: "Ignored",
    dotColor: "bg-neutral-500",
    bgClass: "bg-muted",
    borderClass: "border-border",
  },
};

export function StatusBadge({ status, label, variant = "pill", className }: StatusBadgeProps) {
  const normKey = status.toLowerCase();
  const conf = statusConfig[normKey] || {
    label: status,
    dotColor: "bg-neutral-500",
    bgClass: "bg-muted",
    borderClass: "border-border",
  };

  const displayLabel = label || conf.label;

  if (variant === "dot") {
    return (
      <span
        className={cn(
          "text-foreground inline-flex items-center gap-1.5 text-xs font-medium",
          className,
        )}
      >
        <span className={cn("size-2 shrink-0 rounded-[1px]", conf.dotColor)} />
        <span>{displayLabel}</span>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "text-foreground inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold tracking-tight",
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
