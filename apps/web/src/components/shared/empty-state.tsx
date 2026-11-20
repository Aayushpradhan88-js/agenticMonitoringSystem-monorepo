"use client";

import React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Inbox } from "lucide-react";

interface EmptyStateProps {
  title?: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  title = "No data available",
  description = "There are no records matching your criteria or time range.",
  actionLabel,
  onAction,
  icon,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "border-border bg-card my-4 flex flex-col items-center justify-center rounded-md border p-8 text-center",
        className,
      )}
    >
      <div className="border-border text-foreground mb-3 flex size-12 items-center justify-center rounded-md border bg-[#f3f7f3]">
        {icon || <Inbox className="size-5" />}
      </div>
      <h3 className="text-foreground text-base font-bold">{title}</h3>
      {description && (
        <p className="text-foreground mt-1 max-w-sm text-xs leading-relaxed font-normal">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <Button
          onClick={onAction}
          className="mt-4 h-8 rounded-md bg-[#16a34a] px-3 text-xs font-medium text-white hover:bg-[#15803d]"
        >
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
