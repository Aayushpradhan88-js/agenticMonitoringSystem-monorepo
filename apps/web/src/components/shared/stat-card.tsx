"use client";

import React from "react";
import { cn } from "@/lib/utils";

interface StatCardProps {
  label: string;
  value: string | number;
  description?: string;
  trend?: {
    value: string;
    isGood?: boolean;
  };
  statusColor?: "green" | "red" | "amber" | "neutral";
  icon?: React.ReactNode;
  className?: string;
}

export function StatCard({
  label,
  value,
  description,
  trend,
  statusColor,
  icon,
  className,
}: StatCardProps) {
  const getDotColor = () => {
    switch (statusColor) {
      case "green":
        return "bg-[#16a34a]";
      case "red":
        return "bg-[#dc2626]";
      case "amber":
        return "bg-[#d97706]";
      case "neutral":
        return "bg-neutral-500";
      default:
        return null;
    }
  };

  const dot = getDotColor();

  return (
    <div className={cn("border-border bg-card rounded-md border p-4 transition-colors", className)}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          {dot && <span className={cn("size-2 rounded-[1px]", dot)} />}
          <span className="text-foreground text-xs font-semibold tracking-wider uppercase">
            {label}
          </span>
        </div>
        {icon && <div className="text-foreground shrink-0">{icon}</div>}
      </div>

      <div className="mt-2.5 flex items-baseline gap-2">
        <span className="text-foreground text-2xl font-black tracking-tight">{value}</span>
        {trend && (
          <span
            className={cn("text-xs font-bold", trend.isGood ? "text-[#16a34a]" : "text-[#dc2626]")}
          >
            {trend.value}
          </span>
        )}
      </div>

      {description && (
        <p className="text-foreground mt-1 text-xs leading-snug font-normal">{description}</p>
      )}
    </div>
  );
}
