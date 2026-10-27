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

  const [slowRoutes, slowQueries, timeSeries] = await Promise.all([
    getSlowRoutes({ projectId: selectedProject }),
    getSlowQueries({ projectId: selectedProject }),
    getPerformanceTimeSeries({ projectId: selectedProject }),
  ]);

  return (
    <PerformanceClient slowRoutes={slowRoutes} slowQueries={slowQueries} timeSeries={timeSeries} />
  );
}
