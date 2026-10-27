import React from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/page-header";
import { MonitorsTable } from "@/components/tables/monitors-table";
import { getMonitors, getProjects } from "@/lib/api";

export default async function MonitorsPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; status?: string }>;
}) {
  const resolved = await searchParams;
  const selectedProject = resolved?.project || "all";
  const selectedStatus = resolved?.status || "all";

  const [monitors, projects] = await Promise.all([
    getMonitors({ projectId: selectedProject, status: selectedStatus }),
    getProjects(),
  ]);

  const projectOptions = projects.map((p) => ({
    label: p.name,
    value: p.name,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Uptime Monitors"
        description="Continuous synthetic probes verifying availability, latency and SSL certificates globally."
      >
        <Link href="/dashboard/monitors/new">
          <Button className="h-8 gap-1.5 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]">
            <Plus className="size-3.5" />
            <span>New monitor</span>
          </Button>
        </Link>
      </PageHeader>

      <MonitorsTable monitors={monitors} projectOptions={projectOptions} />
    </div>
  );
}
