"use client";

import React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface UptimeSegment {
  day: number;
  date: string;
  status: "up" | "slow" | "down" | "paused";
  uptime: number;
}

interface UptimeBarProps {
  segments?: UptimeSegment[];
  count?: number;
  uptimePercentage?: number;
  className?: string;
}

export function UptimeBar({
  segments,
  count = 30,
  uptimePercentage = 99.8,
  className,
}: UptimeBarProps) {
  // If no custom segments provided, generate default segments ending today
  const displaySegments =
    segments ||
    Array.from({ length: count }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (count - 1 - i));
      const dateStr = d.toISOString().split("T")[0];
      const isHealthy = uptimePercentage >= 99.0;
      return {
        day: i + 1,
        date: dateStr,
        status: isHealthy ? "up" : uptimePercentage >= 95 ? "slow" : "down",
        uptime: uptimePercentage,
      } as UptimeSegment;
    });

  const getColor = (status: string) => {
    switch (status) {
      case "up":
        return "bg-[#16a34a] hover:bg-[#15803d]";
      case "slow":
        return "bg-[#d97706] hover:bg-[#b45309]";
      case "down":
        return "bg-[#dc2626] hover:bg-[#b91c1c]";
      default:
        return "bg-[#6b7280] hover:bg-[#4b5563]";
    }
  };

  return (
    <div className={cn("border-border bg-card space-y-2 rounded-md border p-4", className)}>
      <div className="text-foreground flex items-center justify-between text-xs font-semibold">
        <span>Uptime (last {displaySegments.length} days)</span>
        <span className="font-bold text-[#16a34a]">{uptimePercentage.toFixed(2)}%</span>
      </div>

      <div className="flex h-9 w-full items-center gap-[3px]">
        {displaySegments.map((seg, idx) => (
          <Tooltip key={idx}>
            <TooltipTrigger className="h-full flex-1 cursor-pointer focus:outline-none">
              <div
                className={cn("h-full w-full rounded-[2px] transition-all", getColor(seg.status))}
              />
            </TooltipTrigger>
            <TooltipContent
              side="top"
              className="border-border bg-card text-foreground rounded-md border p-2 text-xs font-medium shadow-none"
            >
              <div className="text-foreground font-bold">{seg.date}</div>
              <div className="text-foreground text-[11px] font-normal capitalize">
                Status: {seg.status} ({seg.uptime}%)
              </div>
            </TooltipContent>
          </Tooltip>
        ))}
      </div>

      <div className="text-foreground flex items-center justify-between text-[11px] font-medium">
        <span>{displaySegments.length} days ago</span>
        <span className="font-bold">Overall {uptimePercentage.toFixed(1)}%</span>
        <span>Today</span>
      </div>
    </div>
  );
}
