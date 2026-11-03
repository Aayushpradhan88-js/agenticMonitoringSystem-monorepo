import React, { Suspense } from "react";
import { DashboardSidebar } from "@/components/layout/dashboard-sidebar";
import { DashboardTopbar } from "@/components/layout/dashboard-topbar";
import { getProjects, getCurrentUser } from "@/lib/api";

// Reads the session, so it streams in behind the topbar's Suspense boundary.
async function Topbar() {
  const [projects, me] = await Promise.all([getProjects(), getCurrentUser()]);
  return <DashboardTopbar projects={projects} user={me.user} />;
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-background flex h-screen w-full overflow-hidden">
      {/* Desktop Sidebar */}
      <div className="hidden h-full shrink-0 md:flex">
        <Suspense fallback={<div className="h-full w-56 border-r border-[#dde5dd] bg-white" />}>
          <DashboardSidebar />
        </Suspense>
      </div>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Suspense fallback={<div className="h-14 border-b border-[#dde5dd] bg-white" />}>
          <Topbar />
        </Suspense>
        <main className="flex-1 overflow-y-auto p-4 focus:outline-none sm:p-6">
          <div className="mx-auto max-w-7xl space-y-6">
            <Suspense fallback={null}>{children}</Suspense>
          </div>
        </main>
      </div>
    </div>
  );
}
