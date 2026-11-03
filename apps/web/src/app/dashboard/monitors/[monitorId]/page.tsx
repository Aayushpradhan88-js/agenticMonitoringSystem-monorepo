import React from "react";
import { notFound } from "next/navigation";
import {
  getMonitorById,
  getMonitorChecks,
  getIncidents,
  getMonitorTimeSeries,
} from "@/lib/api";
import { MonitorDetailClient } from "@/components/monitors/monitor-detail-client";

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
    getIncidents({ monitorId }),
    getMonitorTimeSeries(monitorId),
  ]);

  return (
    <MonitorDetailClient
      monitor={monitor}
      checks={checks}
      incidents={incidents}
      timeSeries={timeSeries}
    />
  );
}
