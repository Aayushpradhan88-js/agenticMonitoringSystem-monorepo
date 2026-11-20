import React from "react";
import { getLLMUsage } from "@/lib/api";
import { LLMClient } from "@/components/llm/llm-client";

export default async function LLMPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; range?: string }>;
}) {
  const resolved = await searchParams;
  const usage = await getLLMUsage({
    projectId: resolved?.project || "all",
    timeRange: resolved?.range || "24h",
  });

  return <LLMClient usage={usage} />;
}
