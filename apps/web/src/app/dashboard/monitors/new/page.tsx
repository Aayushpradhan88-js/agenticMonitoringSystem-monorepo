import React from "react";
import { PageHeader } from "@/components/shared/page-header";
import { MonitorForm } from "@/components/forms/monitor-form";
import { getProjects, getAlertRules } from "@/lib/api";

export default async function NewMonitorPage() {
  const [projects, alertRules] = await Promise.all([getProjects(), getAlertRules()]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create New Monitor"
        description="Configure target HTTP/HTTPS endpoint, ping frequency, assertions and notification rules."
      />

      <MonitorForm projects={projects} alertRules={alertRules} />
    </div>
  );
}
