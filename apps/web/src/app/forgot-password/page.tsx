"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Activity, AlertCircle, ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

const forgotSchema = z.object({
  email: z.string().email("Enter a valid email address"),
});

type ForgotValues = z.infer<typeof forgotSchema>;

export default function ForgotPasswordPage() {
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
  });

  const onSubmit = async (values: ForgotValues) => {
    setLoading(true);
    try {
      await api("POST", "/auth/forgot-password", values);
      setSent(true);
      toast.success(`If ${values.email} has an account, a reset link is on its way`);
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
          <h1 className="text-lg font-bold tracking-tight text-foreground">Reset password</h1>
          <p className="text-xs font-normal text-foreground">
            Enter your email to receive recovery instructions.
          </p>
        </div>

        {sent ? (
          <div className="space-y-4">
            <div className="rounded-md border border-border bg-green-600/15 p-3 text-xs font-medium text-foreground">
              Check your inbox for a password reset email link.
            </div>
            <Link href="/reset-password">
              <Button className="h-8 w-full rounded-md bg-[#16a34a] text-xs font-bold text-white hover:bg-[#15803d]">
                Proceed to reset token
              </Button>
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-foreground">Email address</label>
              <Input
                type="email"
                placeholder="you@digitalpathshala.org"
                {...register("email")}
                className={`h-8 rounded-md border-border text-xs font-medium text-foreground placeholder:text-foreground ${
                  errors.email ? "border-l-4 border-l-[#dc2626]" : ""
                }`}
              />
              {errors.email && (
                <div className="flex items-center gap-1 text-[11px] font-semibold text-foreground">
                  <AlertCircle className="size-3 text-[#dc2626]" />
                  <span>{errors.email.message}</span>
                </div>
              )}
            </div>

            <Button
              type="submit"
              disabled={loading}
              className="mt-2 h-8 w-full rounded-md bg-[#16a34a] text-xs font-bold text-white hover:bg-[#15803d]"
            >
              {loading ? "Sending link..." : "Send reset link"}
            </Button>
          </form>
        )}

        <div className="border-t border-border pt-2 text-center text-xs font-medium text-foreground">
          <Link
            href="/login"
            className="inline-flex items-center gap-1 font-semibold text-foreground hover:underline"
          >
            <ArrowLeft className="size-3" />
            <span>Back to login</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
