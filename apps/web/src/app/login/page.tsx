"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Button } from "@/components/ui/button";
import { Activity, AlertCircle } from "lucide-react";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

type LoginValues = z.infer<typeof loginSchema>;

export default function LoginPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (values: LoginValues) => {
    setLoading(true);
    try {
      await api("POST", "/auth/login", values);
      router.push("/dashboard");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-background flex min-h-screen flex-col items-center justify-center p-4">
      {/* Brand logo & name */}
      <Link href="/" className="mb-6 flex items-center gap-2">
        <div className="flex size-8 items-center justify-center rounded-md bg-[#16a34a] text-white">
          <Activity className="size-5" />
        </div>
        <span className="text-xl font-black tracking-tight text-foreground">DP Monitor</span>
      </Link>

      <div className="w-full max-w-sm space-y-5 rounded-md border border-border bg-card p-6">
        <div className="space-y-1 text-center">
          <h1 className="text-lg font-bold tracking-tight text-foreground">Log in to your account</h1>
          <p className="text-xs font-normal text-foreground">
            Enter your credentials to access telemetry dashboards.
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-foreground">Email</label>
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

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-foreground">Password</label>
              <Link
                href="/forgot-password"
                className="text-[11px] font-semibold text-foreground hover:underline"
              >
                Forgot password?
              </Link>
            </div>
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

          <Button
            type="submit"
            disabled={loading}
            className="mt-2 h-8 w-full rounded-md bg-[#16a34a] text-xs font-bold text-white hover:bg-[#15803d]"
          >
            {loading ? "Signing in..." : "Log in"}
          </Button>
        </form>

        <div className="border-t border-border pt-2 text-center text-xs font-medium text-foreground">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="font-bold underline">
            Register
          </Link>
        </div>
      </div>
    </div>
  );
}
