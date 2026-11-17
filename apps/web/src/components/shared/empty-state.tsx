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
        "my-4 flex flex-col items-center justify-center rounded-md border border-border bg-card p-8 text-center",
        className,
      )}
    >
      <div className="mb-3 flex size-12 items-center justify-center rounded-md border border-border bg-[#f3f7f3] text-foreground">
        {icon || <Inbox className="size-5" />}
      </div>
      <h3 className="text-base font-bold text-foreground">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-xs leading-relaxed font-normal text-foreground">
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
