import { Skeleton } from "@/components/ui/skeleton";

export default function MonitorsLoading() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between border-b border-[#dde5dd] pb-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-48 rounded-md bg-[#edf4ed]" />
          <Skeleton className="h-4 w-72 rounded-md bg-[#edf4ed]" />
        </div>
        <Skeleton className="h-8 w-28 rounded-md bg-[#edf4ed]" />
      </div>

      <div className="space-y-2">
        <Skeleton className="h-9 w-64 rounded-md bg-[#edf4ed]" />
        <Skeleton className="h-80 w-full rounded-md border border-[#dde5dd] bg-[#edf4ed]" />
      </div>
    </div>
  );
}
