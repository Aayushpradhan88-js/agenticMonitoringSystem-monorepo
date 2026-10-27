import React from "react";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { MonitorForm } from "@/components/forms/monitor-form";
import { getMonitors, getMonitorById, getProjects, getAlertRules } from "@/lib/api";

export async function generateStaticParams() {
  const monitors = await getMonitors();
  return monitors.map((m) => ({ monitorId: m.id }));
}

export default async function EditMonitorPage({
  params,
}: {
  params: Promise<{ monitorId: string }>;
}) {
  const { monitorId } = await params;
  const [monitor, projects, alertRules] = await Promise.all([
    getMonitorById(monitorId),
    getProjects(),
    getAlertRules(),
  ]);

  if (!monitor) {
    notFound();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit Monitor: ${monitor.name}`}
        description="Update probe parameters, payload assertions, or attached escalation policies."
      />

      <MonitorForm
        initialData={monitor}
        projects={projects}
        alertRules={alertRules}
        isEditing={true}
      />
    </div>
  );
}
