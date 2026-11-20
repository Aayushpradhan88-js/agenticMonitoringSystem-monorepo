"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Project, ProjectEnvironment } from "@/types";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable } from "@/components/tables/data-table";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Plus, Activity, AlertTriangle } from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api/browser";

interface ProjectsClientProps {
  initialProjects: Project[];
}

export function ProjectsClient({ initialProjects }: ProjectsClientProps) {
  const router = useRouter();
  const projects = initialProjects;
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState("");
  const [environment, setEnvironment] = useState<ProjectEnvironment>("production");
  const [description, setDescription] = useState("");

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name) {
      toast.error("Project name is required");
      return;
    }
    try {
      const created = await api<Project>("POST", "/projects", { name, environment, description });
      setDialogOpen(false);
      setName("");
      setDescription("");
      toast.success(`Project '${name}' created. Generate an API key on its page to send data.`);
      router.push(`/dashboard/projects/${created.slug}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const columns: ColumnDef<Project>[] = [
    {
      accessorKey: "name",
      header: "Project name",
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="text-foreground cursor-pointer text-xs font-bold hover:underline">
            {row.original.name}
          </span>
          <span className="text-foreground max-w-[260px] truncate text-[11px] font-normal">
            {row.original.description}
          </span>
        </div>
      ),
    },
    {
      accessorKey: "environment",
      header: "Environment",
      cell: ({ row }) => (
        <span className="border-border bg-muted text-foreground rounded-md border px-2 py-0.5 text-[11px] font-semibold uppercase">
          {row.original.environment}
        </span>
      ),
    },
    {
      accessorKey: "monitorsCount",
      header: "Monitors",
      cell: ({ row }) => (
        <div className="text-foreground flex items-center gap-1.5 text-xs font-semibold">
          <Activity className="text-foreground size-3" />
          <span>{row.original.monitorsCount} active</span>
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: "Health status",
      cell: ({ row }) => <StatusBadge status={row.original.status} variant="pill" />,
    },
    {
      accessorKey: "openIncidentsCount",
      header: "Open incidents",
      cell: ({ row }) => {
        const cnt = row.original.openIncidentsCount;
        return cnt > 0 ? (
          <span className="flex items-center gap-1 text-xs font-bold text-[#dc2626]">
            <AlertTriangle className="size-3" />
            <span>{cnt} outage</span>
          </span>
        ) : (
          <span className="text-foreground text-xs font-medium">0</span>
        );
      },
    },
    {
      accessorKey: "lastEventAt",
      header: "Last event",
      cell: ({ row }) => {
        if (!row.original.lastEventAt) {
          return <span className="text-foreground text-xs font-normal">No events yet</span>;
        }
        const d = new Date(row.original.lastEventAt);
        return (
          <span className="text-foreground text-xs font-normal whitespace-nowrap">
            {d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
          </span>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Multi-tenant workload containers with isolated API keys, probe suites and alert routing."
      >
        <Button
          onClick={() => setDialogOpen(true)}
          className="h-8 gap-1.5 rounded-md bg-[#16a34a] px-3 text-xs font-bold text-white hover:bg-[#15803d]"
        >
          <Plus className="size-3.5" />
          <span>New project</span>
        </Button>
      </PageHeader>

      <DataTable
        columns={columns}
        data={projects}
        searchKey="name"
        searchPlaceholder="Filter projects..."
        onRowClick={(p) => router.push(`/dashboard/projects/${p.id}`)}
        emptyTitle="No projects registered"
        emptyDescription="Create a project to start configuring endpoints and probes."
        emptyActionLabel="New project"
        onEmptyAction={() => setDialogOpen(true)}
      />

      {/* New Project Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="border-border bg-card rounded-md border p-6 shadow-none sm:max-w-[440px]">
          <DialogHeader className="space-y-2">
            <DialogTitle className="text-foreground text-left text-base font-bold">
              Create new project
            </DialogTitle>
            <DialogDescription className="text-foreground text-left text-xs font-normal">
              Register a client or internal project to track uptime, APM and errors.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateProject} className="mt-2 space-y-4">
            <div className="space-y-1.5">
              <label className="text-foreground text-xs font-bold">Project name</label>
              <Input
                placeholder="e.g. Payment Gateway Service"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-foreground text-xs font-bold">Environment</label>
              <Select
                value={environment}
                onValueChange={(val) => {
                  if (val) setEnvironment(val as ProjectEnvironment);
                }}
              >
                <SelectTrigger className="border-border bg-card text-foreground h-8 rounded-md text-xs font-medium">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="border-border bg-card text-foreground rounded-md text-xs shadow-none">
                  <SelectItem value="production" className="text-foreground text-xs font-medium">
                    Production
                  </SelectItem>
                  <SelectItem value="staging" className="text-foreground text-xs font-medium">
                    Staging
                  </SelectItem>
                  <SelectItem value="development" className="text-foreground text-xs font-medium">
                    Development
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-foreground text-xs font-bold">Description</label>
              <Input
                placeholder="Brief summary of service responsibilities"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="border-border text-foreground placeholder:text-foreground h-8 rounded-md text-xs font-medium"
              />
            </div>

            <DialogFooter className="mt-4 flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                className="border-border text-foreground hover:bg-accent h-8 rounded-md text-xs font-semibold"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="h-8 rounded-md bg-[#16a34a] px-4 text-xs font-bold text-white hover:bg-[#15803d]"
              >
                Create project
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
