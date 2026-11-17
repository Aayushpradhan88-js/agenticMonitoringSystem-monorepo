"use client";

import React, { useState } from "react";
import { Copy, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface CopyButtonProps {
  value: string;
  label?: string;
  className?: string;
  size?: "xs" | "sm" | "default";
}

export function CopyButton({ value, label, className, size = "xs" }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(label ? `Copied ${label}` : "Copied to clipboard");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Failed to copy");
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      onClick={handleCopy}
      className={cn(
        "h-7 gap-1.5 rounded-md border-border px-2 text-xs font-medium text-foreground hover:bg-accent",
        className,
      )}
      aria-label="Copy to clipboard"
    >
      {copied ? (
        <Check className="size-3 text-[#16a34a]" />
      ) : (
        <Copy className="size-3 text-foreground" />
      )}
      {label && <span>{copied ? "Copied" : label}</span>}
    </Button>
  );
}
