import React from "react";
import { getOrganization, getMembers, getApiKeys, getCurrentUser } from "@/lib/api";
import { SettingsClient } from "@/components/settings/settings-client";

export default async function SettingsPage() {
  const [organization, members, apiKeys, me] = await Promise.all([
    getOrganization(),
    getMembers(),
    getApiKeys(),
    getCurrentUser(),
  ]);

  return (
    <SettingsClient
      organization={organization}
      initialMembers={members}
      initialApiKeys={apiKeys}
      user={me.user}
    />
  );
}
