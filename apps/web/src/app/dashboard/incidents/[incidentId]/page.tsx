import React from "react";
import { notFound } from "next/navigation";
import { getIncidents, getIncidentById, getMonitorChecks } from "@/lib/api";
import { IncidentDetailClient } from "@/components/incidents/incident-detail-client";

export async function generateStaticParams() {
  const incidents = await getIncidents();
  return incidents.map((i) => ({ incidentId: i.id }));
}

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

  const allChecks = await getMonitorChecks(incident.monitorId);
  const failedChecks = allChecks.filter((c) => c.status !== "up");

  return (
    <IncidentDetailClient
      incident={incident}
      failedChecks={failedChecks.length > 0 ? failedChecks : allChecks}
    />
  );
}
