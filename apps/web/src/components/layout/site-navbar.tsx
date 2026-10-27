"use client";

import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Activity } from "lucide-react";

export function SiteNavbar() {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-[#dde5dd] bg-white">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4 sm:px-6">
        {/* Left side: Green Dashboard button, followed by brand name DP Monitor */}
        <div className="flex items-center gap-3">
          <Link href="/dashboard">
            <Button
              size="sm"
              className="h-8 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]"
            >
              Dashboard
            </Button>
          </Link>
          <Link
            href="/"
            className="flex items-center gap-2 text-sm font-bold tracking-tight text-black hover:opacity-80"
          >
            <div className="flex size-6 items-center justify-center rounded-md bg-[#16a34a] text-white">
              <Activity className="size-3.5" />
            </div>
            <span>DP Monitor</span>
          </Link>
        </div>

        {/* Centre links: Features, How it works, Pricing */}
        <nav className="hidden items-center gap-6 text-xs font-semibold text-black md:flex">
          <Link href="/#features" className="transition-colors hover:text-[#16a34a]">
            Features
          </Link>
          <Link href="/#how-it-works" className="transition-colors hover:text-[#16a34a]">
            How it works
          </Link>
          <Link href="/#pricing" className="transition-colors hover:text-[#16a34a]">
            Pricing
          </Link>
        </nav>

        {/* Right side: Log in (ghost) and Get started (outline) */}
        <div className="flex items-center gap-2">
          <Link href="/login">
            <Button
              variant="ghost"
              size="sm"
              className="h-8 rounded-md px-3 text-xs font-semibold text-black hover:bg-[#edf4ed] hover:text-black"
            >
              Log in
            </Button>
          </Link>
          <Link href="/register">
            <Button
              variant="outline"
              size="sm"
              className="h-8 rounded-md border-[#dde5dd] px-3 text-xs font-bold text-black hover:bg-[#edf4ed] hover:text-black"
            >
              Get started
            </Button>
          </Link>
        </div>
      </div>
    </header>
  );
}
