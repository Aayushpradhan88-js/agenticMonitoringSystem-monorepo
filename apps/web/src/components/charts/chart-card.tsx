"use client";

import React from "react";
import { Info, MoreHorizontal } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

interface ChartCardProps {
  title: string;
  infoTooltip?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  headerRight?: React.ReactNode;
  noData?: boolean;
}

export function ChartCard({
  title,
  infoTooltip,
  children,
  className,
  headerRight,
  noData,
}: ChartCardProps) {
  return (
    <div
      className={cn(
        "flex flex-col justify-between overflow-hidden rounded-md border border-border bg-card",
        className,
      )}
    >
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-1.5">
          <h3 className="text-sm font-bold tracking-tight text-foreground">{title}</h3>
          {infoTooltip && (
            <Tooltip>
              <TooltipTrigger
                type="button"
                aria-label="Info"
                className="cursor-pointer text-foreground hover:text-[#16a34a] focus:outline-none"
              >
                <Info className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent className="max-w-xs rounded-md border border-border bg-card p-2 text-xs font-medium text-foreground shadow-none">
                {infoTooltip}
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        <div className="flex items-center gap-2">
          {headerRight}
          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent text-foreground hover:border-border hover:bg-accent focus:outline-none"
              aria-label="Chart menu"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-40 rounded-md border border-border bg-card p-1 text-xs shadow-none"
            >
              <DropdownMenuItem className="cursor-pointer text-xs font-medium text-foreground hover:bg-accent">
                Export PNG
              </DropdownMenuItem>
              <DropdownMenuItem className="cursor-pointer text-xs font-medium text-foreground hover:bg-accent">
                Export CSV
              </DropdownMenuItem>
              <DropdownMenuItem className="cursor-pointer text-xs font-medium text-foreground hover:bg-accent">
                Reset zoom
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-center p-4">
        {noData ? (
          <div className="flex h-52 items-center justify-center">
            <span className="text-sm font-bold text-foreground">No data</span>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
