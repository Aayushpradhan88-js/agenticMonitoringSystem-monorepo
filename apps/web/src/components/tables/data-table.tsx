"use client";

import React, { useState } from "react";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
  getPaginationRowModel,
  getSortedRowModel,
  SortingState,
  getFilteredRowModel,
  ColumnFiltersState,
} from "@tanstack/react-table";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ArrowUpDown, ArrowUp, ArrowDown, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { cn } from "@/lib/utils";

export interface FilterOption {
  key: string;
  label: string;
  options: { label: string; value: string }[];
}

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  searchKey?: string;
  searchPlaceholder?: string;
  filters?: FilterOption[];
  onRowClick?: (row: TData) => void;
  isLoading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  pageSize?: number;
  className?: string;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  searchKey,
  searchPlaceholder = "Search...",
  filters = [],
  onRowClick,
  isLoading = false,
  emptyTitle,
  emptyDescription,
  emptyActionLabel,
  onEmptyAction,
  pageSize = 10,
  className,
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  const [pagination, setPagination] = useState({
    pageIndex: 0,
    pageSize,
  });

  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      columnFilters,
      globalFilter: searchKey ? undefined : globalFilter,
      pagination,
    },
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const totalRows = table.getFilteredRowModel().rows.length;
  const startRow = totalRows === 0 ? 0 : pagination.pageIndex * pagination.pageSize + 1;
  const endRow = Math.min((pagination.pageIndex + 1) * pagination.pageSize, totalRows);

  return (
    <div className={cn("w-full space-y-3", className)}>
      {/* Controls: Search and Filters */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {searchKey ? (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-black" />
              <Input
                placeholder={searchPlaceholder}
                value={(table.getColumn(searchKey)?.getFilterValue() as string) ?? ""}
                onChange={(event) => table.getColumn(searchKey)?.setFilterValue(event.target.value)}
                className="h-8 rounded-md border-[#dde5dd] bg-white pl-8 text-xs font-normal text-black placeholder:text-black focus-visible:ring-1 focus-visible:ring-[#16a34a]"
              />
            </div>
          ) : (
            <div className="relative w-full max-w-xs">
              <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-black" />
              <Input
                placeholder={searchPlaceholder}
                value={globalFilter ?? ""}
                onChange={(e) => setGlobalFilter(e.target.value)}
                className="h-8 rounded-md border-[#dde5dd] bg-white pl-8 text-xs font-normal text-black placeholder:text-black focus-visible:ring-1 focus-visible:ring-[#16a34a]"
              />
            </div>
          )}

          {filters.map((filter) => {
            const currentVal = (table.getColumn(filter.key)?.getFilterValue() as string) ?? "all";
            return (
              <Select
                key={filter.key}
                value={currentVal}
                onValueChange={(val) => {
                  table.getColumn(filter.key)?.setFilterValue(val === "all" ? undefined : val);
                }}
              >
                <SelectTrigger className="h-8 w-[140px] rounded-md border-[#dde5dd] bg-white text-xs font-medium text-black">
                  <SelectValue placeholder={filter.label} />
                </SelectTrigger>
                <SelectContent className="rounded-md border-[#dde5dd] bg-white text-xs text-black shadow-none">
                  <SelectItem value="all" className="text-xs font-medium text-black">
                    All {filter.label.toLowerCase()}
                  </SelectItem>
                  {filter.options.map((opt) => (
                    <SelectItem
                      key={opt.value}
                      value={opt.value}
                      className="text-xs font-medium text-black"
                    >
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            );
          })}
        </div>
      </div>

      {/* Table Container */}
      <div className="overflow-hidden overflow-x-auto rounded-md border border-[#dde5dd] bg-white">
        <Table className="w-full border-collapse">
          <TableHeader className="sticky top-0 z-10 border-b border-[#dde5dd] bg-[#f7faf7]">
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow
                key={headerGroup.id}
                className="border-b border-[#dde5dd] hover:bg-transparent"
              >
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const isSorted = header.column.getIsSorted();
                  return (
                    <TableHead
                      key={header.id}
                      className="h-9 px-3 text-left text-xs font-bold tracking-wider text-black uppercase select-none"
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="flex items-center gap-1.5 hover:text-[#16a34a] focus:outline-none"
                        >
                          <span>
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </span>
                          {isSorted === "asc" ? (
                            <ArrowUp className="size-3 text-[#16a34a]" />
                          ) : isSorted === "desc" ? (
                            <ArrowDown className="size-[#16a34a]" />
                          ) : (
                            <ArrowUpDown className="size-3 text-black opacity-40 hover:opacity-100" />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, rIdx) => (
                <TableRow key={rIdx} className="h-11 border-b border-[#dde5dd]">
                  {columns.map((_, cIdx) => (
                    <TableCell key={cIdx} className="px-3 py-2">
                      <Skeleton className="h-4 w-3/4 rounded-sm bg-[#edf4ed]" />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : table.getRowModel().rows?.length ? (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  onClick={() => onRowClick && onRowClick(row.original)}
                  className={cn(
                    "h-11 border-b border-[#dde5dd] transition-colors",
                    onRowClick ? "cursor-pointer hover:bg-[#f2f8f2]" : "hover:bg-[#f7faf7]",
                  )}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      className="px-3 py-2 align-middle text-xs font-medium text-black"
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-32 p-6 text-center">
                  <EmptyState
                    title={emptyTitle || "No records found"}
                    description={emptyDescription}
                    actionLabel={emptyActionLabel}
                    onAction={onEmptyAction}
                    className="my-0 border-none p-0"
                  />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination Footer */}
      {!isLoading && totalRows > 0 && (
        <div className="flex flex-col items-center justify-between gap-3 px-1 py-1 text-xs font-medium text-black sm:flex-row">
          <div>
            Showing <span className="font-bold">{startRow}</span> to{" "}
            <span className="font-bold">{endRow}</span> of{" "}
            <span className="font-bold">{totalRows}</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span>Rows per page</span>
              <Select
                value={String(pagination.pageSize)}
                onValueChange={(val) =>
                  setPagination((prev) => ({ ...prev, pageSize: Number(val), pageIndex: 0 }))
                }
              >
                <SelectTrigger className="h-7 w-[68px] rounded-md border-[#dde5dd] bg-white text-xs font-semibold text-black">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md border-[#dde5dd] bg-white text-xs text-black shadow-none">
                  <SelectItem value="10" className="text-xs font-medium text-black">
                    10
                  </SelectItem>
                  <SelectItem value="25" className="text-xs font-medium text-black">
                    25
                  </SelectItem>
                  <SelectItem value="50" className="text-xs font-medium text-black">
                    50
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
                className="h-7 w-7 rounded-md border-[#dde5dd] p-0 text-black hover:bg-[#edf4ed] disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft className="size-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
                className="h-7 w-7 rounded-md border-[#dde5dd] p-0 text-black hover:bg-[#edf4ed] disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
