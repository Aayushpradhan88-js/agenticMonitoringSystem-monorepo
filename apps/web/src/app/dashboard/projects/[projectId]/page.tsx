import React from "react";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import {
  getProjectById,
  getMonitors,
  getIncidents,
  getErrorGroups,
  getSlowRoutes,
  getSlowQueries,
  getAlertRules,
  getPerformanceTimeSeries,
} from "@/lib/api";
import { ProjectDetailClient } from "@/components/projects/project-detail-client";

export default async function ProjectDetailPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const project = await getProjectById(projectId);

  if (!project) {
    notFound();
  }

  // Apps send telemetry to the same origin the dashboard is served from.
  const h = await headers();
  const ingestUrl = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("x-forwarded-host") ?? h.get("host")}`;

  const [monitors, incidents, errors, slowRoutes, slowQueries, alertRules, timeSeries] =
    await Promise.all([
      getMonitors({ projectId: project.id }),
      getIncidents({ projectId: project.id }),
      getErrorGroups({ projectId: project.id }),
      getSlowRoutes({ projectId: project.id }),
      getSlowQueries({ projectId: project.id }),
      getAlertRules({ projectId: project.id }),
      getPerformanceTimeSeries({ projectId: project.id }),
    ]);

  return (
    <ProjectDetailClient
      project={project}
      monitors={monitors}
      incidents={incidents}
      errors={errors}
      slowRoutes={slowRoutes}
      slowQueries={slowQueries}
      alertRules={alertRules}
      timeSeries={timeSeries}
      ingestUrl={ingestUrl}
    />
  );
}
