import React from "react";
import { getOrganization, getMembers, getApiKeys } from "@/lib/api";
import { SettingsClient } from "@/components/settings/settings-client";

export default async function SettingsPage() {
  const [organization, members, apiKeys] = await Promise.all([
    getOrganization(),
    getMembers(),
    getApiKeys(),
  ]);

  return (
    <SettingsClient organization={organization} initialMembers={members} initialApiKeys={apiKeys} />
  );
}
