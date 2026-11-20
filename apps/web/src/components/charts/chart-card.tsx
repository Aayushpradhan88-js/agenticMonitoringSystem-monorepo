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
        "border-border bg-card flex flex-col justify-between overflow-hidden rounded-md border",
        className,
      )}
    >
      <div className="border-border flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-1.5">
          <h3 className="text-foreground text-sm font-bold tracking-tight">{title}</h3>
          {infoTooltip && (
            <Tooltip>
              <TooltipTrigger
                type="button"
                aria-label="Info"
                className="text-foreground cursor-pointer hover:text-[#16a34a] focus:outline-none"
              >
                <Info className="size-3.5" />
              </TooltipTrigger>
              <TooltipContent className="border-border bg-card text-foreground max-w-xs rounded-md border p-2 text-xs font-medium shadow-none">
                {infoTooltip}
              </TooltipContent>
            </Tooltip>
          )}
        </div>

        <div className="flex items-center gap-2">
          {headerRight}
          <DropdownMenu>
            <DropdownMenuTrigger
              className="text-foreground hover:border-border hover:bg-accent flex size-7 cursor-pointer items-center justify-center rounded-md border border-transparent focus:outline-none"
              aria-label="Chart menu"
            >
              <MoreHorizontal className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="border-border bg-card w-40 rounded-md border p-1 text-xs shadow-none"
            >
              <DropdownMenuItem className="text-foreground hover:bg-accent cursor-pointer text-xs font-medium">
                Export PNG
              </DropdownMenuItem>
              <DropdownMenuItem className="text-foreground hover:bg-accent cursor-pointer text-xs font-medium">
                Export CSV
              </DropdownMenuItem>
              <DropdownMenuItem className="text-foreground hover:bg-accent cursor-pointer text-xs font-medium">
                Reset zoom
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-center p-4">
        {noData ? (
          <div className="flex h-52 items-center justify-center">
            <span className="text-foreground text-sm font-bold">No data</span>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
