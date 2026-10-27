import React from "react";
import { notFound } from "next/navigation";
import { getErrorGroups, getErrorGroupById, getPerformanceTimeSeries } from "@/lib/api";
import { ErrorDetailClient } from "@/components/errors/error-detail-client";

export async function generateStaticParams() {
  const errors = await getErrorGroups();
  return errors.map((e) => ({ errorId: e.id }));
}

export default async function ErrorDetailPage({
  params,
}: {
  params: Promise<{ errorId: string }>;
}) {
  const { errorId } = await params;
  const error = await getErrorGroupById(errorId);

  if (!error) {
    notFound();
  }

  const occurrencesSeries = await getPerformanceTimeSeries({ projectId: error.projectId });

  return <ErrorDetailClient error={error} occurrencesSeries={occurrencesSeries} />;
}
