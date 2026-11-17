"use client";

import React from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "destructive" | "default";
  onConfirm: () => void;
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  variant = "destructive",
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="rounded-md border border-border bg-card p-6 shadow-none sm:max-w-[420px]">
        <DialogHeader className="space-y-2">
          <DialogTitle className="text-left text-base font-bold text-foreground">{title}</DialogTitle>
          <DialogDescription className="text-left text-xs leading-relaxed font-normal text-foreground">
            {description}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-5 flex items-center justify-end gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-8 rounded-md border-border text-xs font-medium text-foreground hover:bg-accent"
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            onClick={() => {
              onConfirm();
              onOpenChange(false);
            }}
            className={
              variant === "destructive"
                ? "h-8 rounded-md bg-[#dc2626] text-xs font-medium text-white hover:bg-[#b91c1c]"
                : "h-8 rounded-md bg-[#16a34a] text-xs font-medium text-white hover:bg-[#15803d]"
            }
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
