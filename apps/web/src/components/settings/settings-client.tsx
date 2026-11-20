"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Organization, Member, ApiKey, MemberRole } from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable } from "@/components/tables/data-table";
import { CopyButton } from "@/components/shared/copy-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, RotateCw } from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface SettingsClientProps {
  organization: Organization;
  initialMembers: Member[];
  initialApiKeys: ApiKey[];
  user: { name: string; email: string };
}

export function SettingsClient({
  organization,
  initialMembers,
  initialApiKeys,
  user,
}: SettingsClientProps) {
  const router = useRouter();
  const members = initialMembers;
  const apiKeys = initialApiKeys;
  const [orgName, setOrgName] = useState(organization.name);
  const [inviteDialogOpen, setInviteDialogOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<MemberRole>("member");

  // Profile state
  const [profileName, setProfileName] = useState(user.name);
  const [profileEmail, setProfileEmail] = useState(user.email);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail) {
      toast.error("Email is required");
      return;
    }
    try {
      const inv = await api<{ inviteUrl: string }>("POST", "/invitations", {
        email: inviteEmail,
        role: inviteRole,
      });
      await navigator.clipboard.writeText(inv.inviteUrl).catch(() => {});
      setInviteDialogOpen(false);
      setInviteEmail("");
      toast.success(
        `Invitation emailed to ${inviteEmail}. The sign-up link is also on your clipboard.`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  // Rotating a key creates a new one for the same project, then revokes the old one.
  // The full key is only readable now, so it is shown once and copied to the clipboard.
  const handleRegenerateApiKey = async (key: ApiKey) => {
    if (
      !confirm(`Rotate "${key.name}"? Apps using the old key will stop sending data until updated.`)
    ) {
      return;
    }
    try {
      const created = await api<ApiKey>("POST", "/api-keys", {
        projectId: key.projectId,
        name: key.name,
      });
      await api("DELETE", `/api-keys/${key.id}`);
      await navigator.clipboard.writeText(created.key).catch(() => {});
      window.prompt("New API key (copied to clipboard). It will not be shown again:", created.key);
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const handleSaveOrganization = async () => {
    try {
      await api("PATCH", "/organization", { name: orgName });
      toast.success("Organization details saved");
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const memberColumns: ColumnDef<Member>[] = [
    {
      accessorKey: "name",
      header: "Member",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-full bg-[#16a34a] text-xs font-bold text-white">
            {row.original.avatar}
          </div>
          <div className="flex flex-col">
            <span className="text-foreground text-xs font-bold">{row.original.name}</span>
            <span className="text-foreground text-[11px] font-normal">{row.original.email}</span>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "role",
      header: "Organization role",
      cell: ({ row }) => (
        <span className="border-border bg-muted text-foreground rounded-md border px-2 py-0.5 text-xs font-bold uppercase">
          {row.original.role}
        </span>
      ),
    },
    {
      accessorKey: "joinedAt",
      header: "Joined date",
      cell: ({ row }) => {
        const d = new Date(row.original.joinedAt);
        return (
          <span className="text-foreground text-xs font-medium">
            {d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}
          </span>
        );
      },
    },
  ];

  const apiKeyColumns: ColumnDef<ApiKey>[] = [
    {
      accessorKey: "projectName",
      header: "Project association",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-foreground text-xs font-bold">{row.original.projectName}</span>
          <span className="text-foreground text-[11px] font-normal">{row.original.name}</span>
        </div>
      ),
    },
    {
      accessorKey: "key",
      header: "DSN / Secret token",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <span className="border-border bg-muted text-foreground rounded-md border px-2 py-1 font-mono text-xs font-medium">
            {row.original.key}
          </span>
          <CopyButton value={row.original.key} size="xs" />
        </div>
      ),
    },
    {
      accessorKey: "lastUsedAt",
      header: "Last active",
      cell: ({ row }) => (
        <span className="text-foreground text-xs font-medium">
          {row.original.lastUsedAt ? new Date(row.original.lastUsedAt).toLocaleString() : "Never"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleRegenerateApiKey(row.original)}
            className="border-border text-foreground hover:bg-accent h-7 gap-1 text-xs font-semibold"
          >
            <RotateCw className="size-3" />
            <span>Regenerate</span>
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Administration"
        description="Organization management, team permissions, API tokens, and SDK installation setup."
      />

      <Tabs defaultValue="organization" className="w-full space-y-5">
        <TabsList className="border-border bg-muted h-9 rounded-md border p-1">
          <TabsTrigger
            value="organization"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Organization
          </TabsTrigger>
          <TabsTrigger
            value="members"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Members ({members.length})
          </TabsTrigger>
          <TabsTrigger
            value="apikeys"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            API keys
          </TabsTrigger>
          <TabsTrigger
            value="profile"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Profile
          </TabsTrigger>
          <TabsTrigger
            value="install"
            className="text-foreground data-[state=active]:bg-card data-[state=active]:text-foreground rounded-md px-3 py-1 text-xs font-bold"
          >
            Install guide
          </TabsTrigger>
        </TabsList>

        {/* Organization Tab */}
        <TabsContent value="organization" className="space-y-5">
          <div className="border-border bg-card max-w-2xl space-y-5 rounded-md border p-6">
            <h3 className="border-border text-foreground border-b pb-2 text-sm font-bold">
              Organization parameters
            </h3>
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="text-foreground text-xs font-bold">
                  Organization display name
                </label>
                <Input
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-foreground text-xs font-bold">Tenant slug</label>
                <Input
                  defaultValue={organization.slug}
                  disabled
                  className="border-border bg-muted text-foreground h-8 rounded-md font-mono text-xs font-medium"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-foreground text-xs font-bold">Subscription plan tier</label>
                <div className="border-border bg-muted flex items-center justify-between rounded-md border p-3">
                  <div>
                    <span className="text-foreground block text-xs font-bold uppercase">
                      {organization.plan} plan
                    </span>
                    <span className="text-foreground text-[11px] font-normal">
                      Includes 50 synthetic monitors, 1M error events/mo, 1-minute probe frequency.
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => toast.info("Plan upgrade modal")}
                    className="border-border text-foreground hover:bg-accent h-7 text-xs font-semibold"
                  >
                    Manage plan
                  </Button>
                </div>
              </div>

              <div className="pt-2">
                <Button
                  onClick={handleSaveOrganization}
                  className="h-8 rounded-md bg-[#16a34a] px-4 text-xs font-bold text-white hover:bg-[#15803d]"
                >
                  Save changes
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Members Tab */}
        <TabsContent value="members" className="space-y-4">
          <div className="flex justify-end">
            <Button
              onClick={() => setInviteDialogOpen(true)}
              className="h-8 gap-1.5 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]"
            >
              <Plus className="size-3.5" />
              <span>Invite member</span>
            </Button>
          </div>

          <DataTable
            columns={memberColumns}
            data={members}
            searchKey="name"
            searchPlaceholder="Search members..."
          />
        </TabsContent>

        {/* API Keys Tab */}
        <TabsContent value="apikeys" className="space-y-4">
          <div className="border-border bg-card rounded-md border p-4">
            <p className="text-foreground text-xs font-medium">
              Ingestion tokens authenticate applications pushing APM traces, error payloads, and
              custom heartbeats. Keep these keys secure.
            </p>
          </div>

          <DataTable
            columns={apiKeyColumns}
            data={apiKeys}
            searchKey="projectName"
            searchPlaceholder="Filter keys by project..."
          />
        </TabsContent>

        {/* Profile Tab */}
        <TabsContent value="profile" className="space-y-5">
          <div className="border-border bg-card max-w-2xl space-y-5 rounded-md border p-6">
            <h3 className="border-border text-foreground border-b pb-2 text-sm font-bold">
              User profile details
            </h3>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-foreground text-xs font-bold">Your name</label>
                <Input
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-foreground text-xs font-bold">Email address</label>
                <Input
                  value={profileEmail}
                  onChange={(e) => setProfileEmail(e.target.value)}
                  className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
                />
              </div>

              <div className="border-border space-y-3 border-t pt-2">
                <h4 className="text-foreground text-xs font-bold">Change password</h4>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    type="password"
                    placeholder="New password"
                    className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
                  />
                  <Input
                    type="password"
                    placeholder="Confirm new password"
                    className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
                  />
                </div>
              </div>

              <div className="pt-2">
                <Button
                  onClick={() => toast.info("Editing your profile is not available yet")}
                  className="h-8 rounded-md bg-[#16a34a] px-4 text-xs font-bold text-white hover:bg-[#15803d]"
                >
                  Save profile
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* Install Guide Tab (SDK setup for Node, Express, Prisma) */}
        <TabsContent value="install" className="space-y-6">
          <div className="border-border bg-card space-y-5 rounded-md border p-6">
            <div>
              <h3 className="text-foreground text-sm font-bold">
                Node.js & Express Integration Guide
              </h3>
              <p className="text-foreground mt-1 text-xs font-normal">
                Install our zero-dependency agent to capture HTTP request latency, uncaught
                exceptions, and database slow-queries.
              </p>
            </div>

            {/* Step 1: Install */}
            <div className="space-y-2">
              <span className="text-foreground text-xs font-bold">
                1. Install the telemetry package
              </span>
              <div className="border-border bg-muted text-foreground flex items-center justify-between rounded-md border p-3 font-mono text-xs">
                <code>bun add @dp-monitor/node @dp-monitor/express</code>
                <CopyButton
                  value="bun add @dp-monitor/node @dp-monitor/express"
                  label="Install command"
                />
              </div>
            </div>

            {/* Step 2: Express Setup */}
            <div className="space-y-2">
              <span className="text-foreground text-xs font-bold">
                2. Configure Express middleware
              </span>
              <div className="border-border bg-card text-foreground relative rounded-md border border-l-4 border-l-[#16a34a] p-3 font-mono text-xs leading-relaxed">
                <pre>{`import express from "express";
import { dpMonitorMiddleware, dpErrorHandler } from "@dp-monitor/express";

const app = express();

// Track incoming HTTP requests & latency
app.use(dpMonitorMiddleware({
  apiKey: process.env.DP_MONITOR_API_KEY,
  projectId: "proj_robotech",
}));

// Your application routes here
app.get("/api/v1/health", (req, res) => res.json({ status: "ok" }));

// Catch runtime errors before standard error handling
app.use(dpErrorHandler());

app.listen(3000);`}</pre>
                <div className="absolute top-2 right-2">
                  <CopyButton
                    value={`import express from "express";\nimport { dpMonitorMiddleware, dpErrorHandler } from "@dp-monitor/express";\n\nconst app = express();\n\napp.use(dpMonitorMiddleware({\n  apiKey: process.env.DP_MONITOR_API_KEY,\n  projectId: "proj_robotech",\n}));\n\napp.get("/api/v1/health", (req, res) => res.json({ status: "ok" }));\napp.use(dpErrorHandler());\napp.listen(3000);`}
                    label="Express code"
                  />
                </div>
              </div>
            </div>

            {/* Step 3: Prisma Slow Query Hook */}
            <div className="space-y-2">
              <span className="text-foreground text-xs font-bold">
                3. Prisma slow-query telemetry hook
              </span>
              <div className="border-border bg-card text-foreground relative rounded-md border border-l-4 border-l-[#2563eb] p-3 font-mono text-xs leading-relaxed">
                <pre>{`import { PrismaClient } from "@prisma/client";
import { recordSlowQuery } from "@dp-monitor/node";

const prisma = new PrismaClient();

// Query middleware logging queries exceeding 500ms
prisma.$use(async (params, next) => {
  const before = performance.now();
  const result = await next(params);
  const duration = performance.now() - before;

  if (duration > 500) {
    recordSlowQuery({
      query: \`\${params.model}.\${params.action}\`,
      duration,
      args: params.args,
    });
  }

  return result;
});`}</pre>
                <div className="absolute top-2 right-2">
                  <CopyButton
                    value={`import { PrismaClient } from "@prisma/client";\nimport { recordSlowQuery } from "@dp-monitor/node";\n\nconst prisma = new PrismaClient();\n\nprisma.$use(async (params, next) => {\n  const before = performance.now();\n  const result = await next(params);\n  const duration = performance.now() - before;\n  if (duration > 500) {\n    recordSlowQuery({\n      query: \`\${params.model}.\${params.action}\`,\n      duration,\n      args: params.args,\n    });\n  }\n  return result;\n});`}
                    label="Prisma code"
                  />
                </div>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      {/* Invite Member Dialog */}
      <Dialog open={inviteDialogOpen} onOpenChange={setInviteDialogOpen}>
        <DialogContent className="border-border bg-card rounded-md border p-6 shadow-none sm:max-w-[420px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-foreground text-left text-base font-bold">
              Invite team member
            </DialogTitle>
            <DialogDescription className="text-foreground text-left text-xs font-normal">
              Send an email invitation to collaborate on monitoring dashboards.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleInvite} className="mt-2 space-y-4">
            <div className="space-y-1.5">
              <label className="text-foreground text-xs font-bold">Email address</label>
              <Input
                type="email"
                placeholder="colleague@digitalpathshala.org"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-foreground text-xs font-bold">Role</label>
              <Select
                value={inviteRole}
                onValueChange={(val) => {
                  if (val) setInviteRole(val as MemberRole);
                }}
              >
                <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-medium">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
                  <SelectItem value="admin" className="text-foreground text-xs font-medium">
                    Admin (full configure permissions)
                  </SelectItem>
                  <SelectItem value="member" className="text-foreground text-xs font-medium">
                    Member (create monitors & resolve incidents)
                  </SelectItem>
                  <SelectItem value="viewer" className="text-foreground text-xs font-medium">
                    Viewer (read-only dashboards)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <DialogFooter className="mt-4 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setInviteDialogOpen(false)}
                className="border-border text-foreground hover:bg-accent h-8 rounded-md text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-8 rounded-md bg-[#16a34a] px-4 text-xs font-bold text-white hover:bg-[#15803d]"
              >
                Send invitation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
