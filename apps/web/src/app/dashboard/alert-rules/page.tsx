import React from "react";
import { getAlertRules, getChannels, getAlertLogs } from "@/lib/api";
import { AlertRulesClient } from "@/components/alert-rules/alert-rules-client";

export default async function AlertRulesPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string }>;
}) {
  const resolved = await searchParams;
  const selectedProject = resolved?.project || "all";

  const [rules, channels, logs] = await Promise.all([
    getAlertRules({ projectId: selectedProject }),
    getChannels(),
    getAlertLogs({ projectId: selectedProject }),
  ]);

  return <AlertRulesClient initialRules={rules} initialChannels={channels} logs={logs} />;
}
