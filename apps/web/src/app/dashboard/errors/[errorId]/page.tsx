import React from "react";
import { notFound } from "next/navigation";
import { getErrorGroupById, getErrorTimeSeries } from "@/lib/api";
import { ErrorDetailClient } from "@/components/errors/error-detail-client";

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

  const occurrencesSeries = await getErrorTimeSeries(error.id);

  return <ErrorDetailClient error={error} occurrencesSeries={occurrencesSeries} />;
}
