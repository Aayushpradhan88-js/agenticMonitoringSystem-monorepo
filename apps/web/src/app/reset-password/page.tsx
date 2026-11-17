"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { PasswordInput } from "@/components/ui/password-input";
import { Button } from "@/components/ui/button";
import { Activity, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

const resetSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(6, "Confirm password is required"),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type ResetValues = z.infer<typeof resetSchema>;

export default function ResetPasswordPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
  });

  const onSubmit = async (values: ResetValues) => {
    setLoading(true);
    try {
      const token = new URLSearchParams(window.location.search).get("token") ?? "";
      await api("POST", "/auth/reset-password", { token, password: values.password });
      toast.success("Password reset successfully. Please log in.");
      router.push("/login");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-background flex min-h-screen flex-col items-center justify-center p-4">
      <Link href="/" className="mb-6 flex items-center gap-2">
        <div className="flex size-8 items-center justify-center rounded-md bg-[#16a34a] text-white">
          <Activity className="size-5" />
        </div>
        <span className="text-xl font-black tracking-tight text-foreground">DP Monitor</span>
      </Link>

      <div className="w-full max-w-sm space-y-5 rounded-md border border-border bg-card p-6">
        <div className="space-y-1 text-center">
          <h1 className="text-lg font-bold tracking-tight text-foreground">Set new password</h1>
          <p className="text-xs font-normal text-foreground">
            Enter and confirm your new secure password.
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-foreground">New password</label>
            <PasswordInput
              placeholder="••••••••"
              {...register("password")}
              className={`h-8 rounded-md border-border text-xs font-medium text-foreground placeholder:text-foreground ${
                errors.password ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.password && (
              <div className="flex items-center gap-1 text-[11px] font-semibold text-foreground">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.password.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold text-foreground">Confirm new password</label>
            <PasswordInput
              placeholder="••••••••"
              {...register("confirmPassword")}
              className={`h-8 rounded-md border-border text-xs font-medium text-foreground placeholder:text-foreground ${
                errors.confirmPassword ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.confirmPassword && (
              <div className="flex items-center gap-1 text-[11px] font-semibold text-foreground">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.confirmPassword.message}</span>
              </div>
            )}
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="mt-2 h-8 w-full rounded-md bg-[#16a34a] text-xs font-bold text-white hover:bg-[#15803d]"
          >
            {loading ? "Updating password..." : "Update password"}
          </Button>
        </form>

        <div className="border-t border-border pt-2 text-center text-xs font-medium text-foreground">
          <Link href="/login" className="font-bold underline">
            Back to login
          </Link>
        </div>
      </div>
    </div>
  );
}
