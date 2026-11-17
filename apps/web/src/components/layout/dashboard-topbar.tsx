"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Menu,
  RotateCw,
  FolderKanban,
  Clock,
  User,
  LogOut,
  Settings as SettingsIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { DashboardSidebar } from "./dashboard-sidebar";
import { useDashboardParams } from "@/hooks/use-dashboard-params";
import { Project } from "@/types";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface DashboardTopbarProps {
  projects: Project[];
  user: { name: string; email: string };
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

export function DashboardTopbar({ projects, user }: DashboardTopbarProps) {
  const router = useRouter();
  const { selectedProject, selectedRange, setParams } = useDashboardParams();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = () => {
    setIsRefreshing(true);
    router.refresh();
    setTimeout(() => setIsRefreshing(false), 800);
  };

  const handleLogout = async () => {
    try {
      await api("POST", "/auth/logout");
      router.push("/login");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <header className="sticky top-0 z-40 flex h-14 w-full items-center justify-between border-b border-border bg-card px-4">
      {/* Mobile hamburger & Sheet */}
      <div className="flex items-center gap-2">
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger
            className="flex size-8 cursor-pointer items-center justify-center rounded-md border border-border text-foreground md:hidden"
            aria-label="Open navigation menu"
          >
            <Menu className="size-4" />
          </SheetTrigger>
          <SheetContent
            side="left"
            className="w-56 border-r border-border bg-card p-0 shadow-none"
          >
            <DashboardSidebar onNavClick={() => setMobileOpen(false)} />
          </SheetContent>
        </Sheet>

        {/* Project Selector Dropdown */}
        <div className="flex items-center gap-1.5">
          <FolderKanban className="hidden size-4 shrink-0 text-foreground sm:block" />
          <Select
            value={selectedProject}
            onValueChange={(val: string | null) => setParams({ project: val ?? "all" })}
          >
            <SelectTrigger className="h-8 max-w-[200px] min-w-[140px] rounded-md border-border bg-card text-xs font-semibold text-foreground">
              <SelectValue placeholder="All projects" />
            </SelectTrigger>
            <SelectContent className="rounded-md border-border bg-card text-xs text-foreground shadow-none">
              <SelectItem value="all" className="text-xs font-semibold text-foreground">
                All projects
              </SelectItem>
              {projects.map((proj) => (
                <SelectItem
                  key={proj.id}
                  value={proj.id}
                  className="text-xs font-semibold text-foreground"
                >
                  {proj.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Time Range Selector */}
        <div className="flex items-center gap-1.5">
          <Clock className="hidden size-4 shrink-0 text-foreground sm:block" />
          <Select
            value={selectedRange}
            onValueChange={(val: string | null) => setParams({ range: val ?? "24h" })}
          >
            <SelectTrigger className="h-8 w-[125px] rounded-md border-border bg-card text-xs font-semibold text-foreground">
              <SelectValue placeholder="24 hours" />
            </SelectTrigger>
            <SelectContent className="rounded-md border-border bg-card text-xs text-foreground shadow-none">
              <SelectItem value="15m" className="text-xs font-semibold text-foreground">
                Last 15 minutes
              </SelectItem>
              <SelectItem value="1h" className="text-xs font-semibold text-foreground">
                Last 1 hour
              </SelectItem>
              <SelectItem value="24h" className="text-xs font-semibold text-foreground">
                Last 24 hours
              </SelectItem>
              <SelectItem value="7d" className="text-xs font-semibold text-foreground">
                Last 7 days
              </SelectItem>
              <SelectItem value="30d" className="text-xs font-semibold text-foreground">
                Last 30 days
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Right side: Refresh & User Avatar */}
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          className="h-8 gap-1.5 rounded-md border-border px-2.5 text-xs font-semibold text-foreground hover:bg-accent"
          aria-label="Refresh data"
        >
          <RotateCw
            className={`size-3.5 text-foreground ${isRefreshing ? "animate-spin text-[#16a34a]" : ""}`}
          />
          <span className="hidden sm:inline">Refresh</span>
        </Button>

        {/* User avatar dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger
            className="flex size-8 cursor-pointer items-center justify-center rounded-full bg-[#16a34a] text-xs font-bold text-white hover:opacity-90 focus:outline-none"
            aria-label="User profile menu"
          >
            {initials(user.name)}
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-48 rounded-md border border-border bg-card p-1 text-xs shadow-none"
          >
            <div className="mb-1 border-b border-border px-2 py-1.5">
              <p className="text-xs font-bold text-foreground">{user.name}</p>
              <p className="text-[11px] font-normal text-foreground">{user.email}</p>
            </div>
            <DropdownMenuItem
              onClick={() => router.push("/dashboard/settings")}
              className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground hover:bg-accent"
            >
              <User className="size-3.5" />
              <span>Profile</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => router.push("/dashboard/settings")}
              className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground hover:bg-accent"
            >
              <SettingsIcon className="size-3.5" />
              <span>Settings</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              onClick={handleLogout}
              className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#dc2626] hover:bg-red-500/15"
            >
              <LogOut className="size-3.5" />
              <span>Log out</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
