"use client";

import { useSearchParams, useRouter, usePathname } from "next/navigation";
import { useCallback } from "react";

export function useDashboardParams() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const selectedProject = searchParams.get("project") || "all";
  const selectedRange = searchParams.get("range") || "24h";

  const setParams = useCallback(
    (updates: { project?: string; range?: string }) => {
      const params = new URLSearchParams(searchParams.toString());
      if (updates.project !== undefined) {
        if (updates.project === "all") {
          params.delete("project");
        } else {
          params.set("project", updates.project);
        }
      }
      if (updates.range !== undefined) {
        if (updates.range === "24h") {
          params.delete("range");
        } else {
          params.set("range", updates.range);
        }
      }
      const qs = params.toString();
      router.push(`${pathname}${qs ? `?${qs}` : ""}`);
    },
    [pathname, router, searchParams],
  );

  return {
    selectedProject,
    selectedRange,
    setParams,
  };
}
