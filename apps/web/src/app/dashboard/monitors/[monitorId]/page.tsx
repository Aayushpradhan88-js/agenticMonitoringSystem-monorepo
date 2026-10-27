import React from "react";
import { notFound } from "next/navigation";
import {
  getMonitors,
  getMonitorById,
  getMonitorChecks,
  getIncidents,
  getMonitorTimeSeries,
} from "@/lib/api";
import { MonitorDetailClient } from "@/components/monitors/monitor-detail-client";

export async function generateStaticParams() {
  const monitors = await getMonitors();
  return monitors.map((m) => ({ monitorId: m.id }));
}

export default async function MonitorDetailPage({
  params,
}: {
  params: Promise<{ monitorId: string }>;
}) {
  const { monitorId } = await params;
  const monitor = await getMonitorById(monitorId);

  if (!monitor) {
    notFound();
  }

  const [checks, incidents, timeSeries] = await Promise.all([
    getMonitorChecks(monitorId),
    getIncidents({ projectId: monitor.projectId }),
    getMonitorTimeSeries(monitorId),
  ]);

  const monitorIncidents = incidents.filter((i) => i.monitorId === monitorId);

  return (
    <MonitorDetailClient
      monitor={monitor}
      checks={checks}
      incidents={monitorIncidents}
      timeSeries={timeSeries}
    />
  );
}
