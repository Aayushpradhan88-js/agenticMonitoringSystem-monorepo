import React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

interface LoadingSpinnerProps {
  label?: string;
  className?: string;
}

// The one loading indicator used across the app (pages, tables, charts).
export function LoadingSpinner({ label = "Loading…", className }: LoadingSpinnerProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn("flex items-center justify-center gap-2 py-10", className)}
    >
      <Loader2 className="size-5 animate-spin text-[#16a34a]" />
      <span className="text-foreground text-xs font-medium">{label}</span>
    </div>
  );
}

// Full-height variant for route-level loading.tsx files.
export function PageLoading({ label }: { label?: string }) {
  return <LoadingSpinner label={label} className="min-h-[60vh]" />;
}
