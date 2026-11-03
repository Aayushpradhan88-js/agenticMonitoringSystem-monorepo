import React from "react";
import { getSlowRoutes, getSlowQueries, getPerformanceTimeSeries } from "@/lib/api";
import { PerformanceClient } from "@/components/performance/performance-client";

export default async function PerformancePage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; range?: string }>;
}) {
  const resolved = await searchParams;
  const selectedProject = resolved?.project || "all";
  const range = resolved?.range || "24h";

  const [slowRoutes, slowQueries, timeSeries] = await Promise.all([
    getSlowRoutes({ projectId: selectedProject, timeRange: range }),
    getSlowQueries({ projectId: selectedProject, timeRange: range }),
    getPerformanceTimeSeries({ projectId: selectedProject, timeRange: range }),
  ]);

  return (
    <PerformanceClient slowRoutes={slowRoutes} slowQueries={slowQueries} timeSeries={timeSeries} />
  );
}
