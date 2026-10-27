import { Skeleton } from "@/components/ui/skeleton";

export default function DashboardLoading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-[#dde5dd] pb-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48 rounded-md bg-[#edf4ed]" />
          <Skeleton className="h-4 w-72 rounded-md bg-[#edf4ed]" />
        </div>
        <Skeleton className="h-8 w-28 rounded-md bg-[#edf4ed]" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-24 rounded-md border border-[#dde5dd] bg-[#edf4ed]" />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Skeleton className="h-80 rounded-md border border-[#dde5dd] bg-[#edf4ed] lg:col-span-8" />
        <Skeleton className="h-80 rounded-md border border-[#dde5dd] bg-[#edf4ed] lg:col-span-4" />
      </div>
    </div>
  );
}
