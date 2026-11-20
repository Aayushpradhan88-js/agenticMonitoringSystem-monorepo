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

const registerSchema = z.object({
  name: z.string().min(2, "Name must be at least 2 characters"),
  email: z.string().email("Enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  // Only used by the very first sign-up, which creates the organization; later users join it.
  organizationName: z.string().optional(),
});

type RegisterValues = z.infer<typeof registerSchema>;

export default function RegisterPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (values: RegisterValues) => {
    setLoading(true);
    try {
      const inviteToken = new URLSearchParams(window.location.search).get("invite") ?? undefined;
      await api("POST", "/auth/register", { ...values, inviteToken });
      toast.success(`Welcome, ${values.name}`);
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
      <Link href="/" className="mb-6 flex items-center gap-2">
        <div className="flex size-8 items-center justify-center rounded-md bg-[#16a34a] text-white">
          <Activity className="size-5" />
        </div>
        <span className="text-foreground text-xl font-black tracking-tight">DP Monitor</span>
      </Link>

      <div className="border-border bg-card w-full max-w-sm space-y-5 rounded-md border p-6">
        <div className="space-y-1 text-center">
          <h1 className="text-foreground text-lg font-bold tracking-tight">Create your account</h1>
          <p className="text-foreground text-xs font-normal">
            Get started with DP Monitor in under 2 minutes.
          </p>
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5">
          <div className="space-y-1">
            <label className="text-foreground text-xs font-bold">Full name</label>
            <Input
              placeholder="e.g. Aayush Sharma"
              {...register("name")}
              className={`border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium ${
                errors.name ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.name && (
              <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.name.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-foreground text-xs font-bold">Work email</label>
            <Input
              type="email"
              placeholder="you@digitalpathshala.org"
              {...register("email")}
              className={`border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium ${
                errors.email ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.email && (
              <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.email.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-foreground text-xs font-bold">
              Organization name <span className="font-normal">(first account only)</span>
            </label>
            <Input
              placeholder="e.g. Digital Pathshala"
              {...register("organizationName")}
              className={`border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium ${
                errors.organizationName ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.organizationName && (
              <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
                <AlertCircle className="size-3 text-[#dc2626]" />
                <span>{errors.organizationName.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <label className="text-foreground text-xs font-bold">Password</label>
            <PasswordInput
              placeholder="At least 6 characters"
              {...register("password")}
              className={`border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium ${
                errors.password ? "border-l-4 border-l-[#dc2626]" : ""
              }`}
            />
            {errors.password && (
              <div className="text-foreground flex items-center gap-1 text-[11px] font-semibold">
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
            {loading ? "Creating account..." : "Start monitoring"}
          </Button>
        </form>

        <div className="border-border text-foreground border-t pt-2 text-center text-xs font-medium">
          Already registered?{" "}
          <Link href="/login" className="font-bold underline">
            Log in
          </Link>
        </div>
      </div>
    </div>
  );
}
