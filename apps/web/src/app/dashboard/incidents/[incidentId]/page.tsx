import React from "react";
import { notFound } from "next/navigation";
import { getIncidentById, getMonitorChecks } from "@/lib/api";
import { IncidentDetailClient } from "@/components/incidents/incident-detail-client";

export default async function IncidentDetailPage({
  params,
}: {
  params: Promise<{ incidentId: string }>;
}) {
  const { incidentId } = await params;
  const incident = await getIncidentById(incidentId);

  if (!incident) {
    notFound();
  }

  // Rule incidents (error spike, slow p95…) have no monitor, so no checks to show.
  const allChecks = incident.monitorId ? await getMonitorChecks(incident.monitorId) : [];
  const failedChecks = allChecks.filter((c) => c.status !== "up");

  return (
    <IncidentDetailClient
      incident={incident}
      failedChecks={failedChecks.length > 0 ? failedChecks : allChecks}
    />
  );
}
