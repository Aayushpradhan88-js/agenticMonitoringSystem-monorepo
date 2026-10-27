import React from "react";
import { PageHeader } from "@/components/shared/page-header";
import { IncidentsTable } from "@/components/tables/incidents-table";
import { getIncidents } from "@/lib/api";

export default async function IncidentsPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; status?: string }>;
}) {
  const resolved = await searchParams;
  const selectedProject = resolved?.project || "all";
  const selectedStatus = resolved?.status || "all";

  const incidents = await getIncidents({
    projectId: selectedProject,
    status: selectedStatus,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Outages & Incidents"
        description="Historical log and active service disruptions identified by synthetic probes."
      />

      <IncidentsTable incidents={incidents} />
    </div>
  );
}
