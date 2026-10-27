import React from "react";
import { PageHeader } from "@/components/shared/page-header";
import { ErrorsTable } from "@/components/tables/errors-table";
import { getErrorGroups } from "@/lib/api";

export default async function ErrorsPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; status?: string }>;
}) {
  const resolved = await searchParams;
  const selectedProject = resolved?.project || "all";
  const selectedStatus = resolved?.status || "all";

  const errors = await getErrorGroups({
    projectId: selectedProject,
    status: selectedStatus,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Application Errors"
        description="Grouped runtime exceptions, unhandled rejections and stack trace telemetry."
      />

      <ErrorsTable errors={errors} />
    </div>
  );
}
