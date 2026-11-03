import React from "react";
import {
  getProjects,
  getMonitors,
  getIncidents,
  getPerformanceTimeSeries,
  getEmptyTimeSeries,
  getOverviewStats,
} from "@/lib/api";
import { DashboardOverviewClient } from "@/components/dashboard/overview-client";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; range?: string }>;
}) {
  const resolvedParams = await searchParams;
  const selectedProject = resolvedParams?.project || "all";
  const range = resolvedParams?.range || "24h";

  const [projects, monitors, incidents, timeSeries, emptySeries, stats] = await Promise.all([
    getProjects(),
    getMonitors({ projectId: selectedProject }),
    getIncidents({ projectId: selectedProject }),
    getPerformanceTimeSeries({ projectId: selectedProject, timeRange: range }),
    getEmptyTimeSeries(),
    getOverviewStats(selectedProject),
  ]);

  return (
    <DashboardOverviewClient
      projects={projects}
      monitors={monitors}
      incidents={incidents}
      timeSeries={timeSeries}
      emptySeries={emptySeries}
      stats={stats}
      selectedProject={selectedProject}
    />
  );
}
