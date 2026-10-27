import React from "react";
import { PageHeader } from "@/components/shared/page-header";
import { AlertRuleForm } from "@/components/forms/alert-rule-form";
import { getProjects, getChannels } from "@/lib/api";

export default async function NewAlertRulePage() {
  const [projects, channels] = await Promise.all([getProjects(), getChannels()]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Alert Rule"
        description="Define metric threshold, breach duration and notification distribution channels."
      />

      <AlertRuleForm projects={projects} channels={channels} />
    </div>
  );
}
