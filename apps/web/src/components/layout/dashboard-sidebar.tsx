"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  FolderKanban,
  Activity,
  AlertTriangle,
  Bug,
  Gauge,
  Bell,
  Settings,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const SIDEBAR_NAV_ITEMS = [
  {
    label: "Overview",
    href: "/dashboard",
    icon: LayoutDashboard,
    exact: true,
  },
  {
    label: "Projects",
    href: "/dashboard/projects",
    icon: FolderKanban,
    exact: false,
  },
  {
    label: "Monitor",
    href: "/dashboard/monitors",
    icon: Activity,
    exact: false,
  },
  {
    label: "Incidents",
    href: "/dashboard/incidents",
    icon: AlertTriangle,
    exact: false,
  },
  {
    label: "Errors",
    href: "/dashboard/errors",
    icon: Bug,
    exact: false,
  },
  {
    label: "Performance",
    href: "/dashboard/performance",
    icon: Gauge,
    exact: false,
  },
  {
    label: "Alert rules",
    href: "/dashboard/alert-rules",
    icon: Bell,
    exact: false,
  },
  {
    label: "Settings",
    href: "/dashboard/settings",
    icon: Settings,
    exact: false,
  },
];

interface DashboardSidebarProps {
  onNavClick?: () => void;
  className?: string;
}

export function DashboardSidebar({ onNavClick, className }: DashboardSidebarProps) {
  const pathname = usePathname();

  return (
    <aside
      className={cn(
        "flex h-full w-56 flex-col justify-between border-r border-[#dde5dd] bg-white p-3",
        className,
      )}
    >
      <div className="space-y-4">
        {/* Brand header */}
        <div className="px-2 pt-1 pb-2">
          <Link
            href="/dashboard"
            onClick={onNavClick}
            className="flex items-center gap-2.5 text-sm font-bold tracking-tight text-black"
          >
            <div className="flex size-7 items-center justify-center rounded-md bg-[#16a34a] text-white">
              <Activity className="size-4" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm leading-tight font-extrabold text-black">DP Monitor</span>
              <span className="text-[10px] font-semibold tracking-wider text-black uppercase">
                Digital Pathshala
              </span>
            </div>
          </Link>
        </div>

        {/* Sidebar Nav */}
        <nav className="space-y-1">
          {SIDEBAR_NAV_ITEMS.map((item) => {
            const isActive = item.exact ? pathname === item.href : pathname.startsWith(item.href);
            const Icon = item.icon;

            return (
              <Link
                key={item.label}
                href={item.href}
                onClick={onNavClick}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-semibold transition-colors",
                  isActive ? "bg-[#16a34a] text-white" : "text-black hover:bg-[#edf4ed]",
                )}
              >
                <Icon className={cn("size-4 shrink-0", isActive ? "text-white" : "text-black")} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* System status pill in footer */}
      <div className="rounded-md border border-[#dde5dd] bg-[#f7faf7] p-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold text-black">
          <ShieldAlert className="size-3.5 text-[#16a34a]" />
          <span>Cluster status</span>
        </div>
        <p className="mt-1 text-[11px] font-medium text-black">
          Global probe nodes 100% operational
        </p>
      </div>
    </aside>
  );
}
