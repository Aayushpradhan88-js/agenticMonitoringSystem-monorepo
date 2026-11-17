"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Activity } from "lucide-react";
import { ThemeToggleIcon } from "@/components/theme/theme-toggle";

type AuthState = "unknown" | "signed-in" | "signed-out";

// The session cookie is httpOnly, so ask the API who we are. Plain fetch, not api():
// api() redirects to /login on 401, which is wrong for a public page.
function useAuthState(): AuthState {
  const [state, setState] = useState<AuthState>("unknown");
  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/me", { credentials: "same-origin" })
      .then((res) => !cancelled && setState(res.ok ? "signed-in" : "signed-out"))
      .catch(() => !cancelled && setState("signed-out"));
    return () => {
      cancelled = true;
    };
  }, []);
  return state;
}

export function SiteNavbar() {
  const auth = useAuthState();

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border bg-card">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2 text-sm font-bold tracking-tight text-foreground hover:opacity-80"
        >
          <div className="flex size-6 items-center justify-center rounded-md bg-[#16a34a] text-white">
            <Activity className="size-3.5" />
          </div>
          <span>DP Monitor</span>
        </Link>

        {/* Nothing until the session check answers, so the buttons never flicker. */}
        <div className="flex min-h-8 items-center gap-2">
          <ThemeToggleIcon />
          {auth === "signed-in" && (
            <Link href="/dashboard">
              <Button
                size="sm"
                className="h-8 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]"
              >
                Dashboard
              </Button>
            </Link>
          )}
          {auth === "signed-out" && (
            <>
              <Link href="/login">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 rounded-md px-3 text-xs font-semibold text-foreground hover:bg-accent hover:text-foreground"
                >
                  Log in
                </Button>
              </Link>
              <Link href="/register">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-md border-border px-3 text-xs font-bold text-foreground hover:bg-accent hover:text-foreground"
                >
                  Get started
                </Button>
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
