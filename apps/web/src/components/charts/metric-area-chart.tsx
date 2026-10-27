"use client";

import React from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from "recharts";
import { ChartCard } from "./chart-card";
import { Skeleton } from "@/components/ui/skeleton";
import { TimeSeriesPoint } from "@/types";

export interface ChartSeries {
  key: string;
  name: string;
  color?: string;
  unit?: string;
}

export interface ThresholdConfig {
  value: number;
  label: string;
  color?: string;
}

interface MetricAreaChartProps {
  title: string;
  data: TimeSeriesPoint[];
  series?: ChartSeries[];
  threshold?: ThresholdConfig;
  unit?: string;
  height?: number;
  infoTooltip?: string;
  isLoading?: boolean;
  onDrillDown?: (point: TimeSeriesPoint) => void;
  className?: string;
}

const DEFAULT_SERIES: ChartSeries[] = [{ key: "value", name: "Value", color: "#2563eb", unit: "" }];

export function MetricAreaChart({
  title,
  data,
  series = DEFAULT_SERIES,
  threshold,
  unit = "",
  height = 240,
  infoTooltip,
  isLoading = false,
  onDrillDown,
  className,
}: MetricAreaChartProps) {
  if (isLoading) {
    return (
      <ChartCard title={title} infoTooltip={infoTooltip} className={className}>
        <div className="space-y-3 py-6" style={{ height }}>
          <Skeleton className="h-6 w-1/3 rounded-md bg-[#edf4ed]" />
          <Skeleton className="h-full w-full rounded-md bg-[#edf4ed]" />
        </div>
      </ChartCard>
    );
  }

  const noData = !data || data.length === 0;

  return (
    <ChartCard title={title} infoTooltip={infoTooltip} className={className} noData={noData}>
      <div className="flex w-full flex-col">
        {threshold && (
          <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-black">
            <span
              className="inline-block size-2 rounded-[1px]"
              style={{ backgroundColor: threshold.color || "#84cc16" }}
            />
            <span>{threshold.label}</span>
          </div>
        )}

        <div style={{ height, width: "100%" }}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={data}
              margin={{ top: 8, right: 12, left: -20, bottom: 4 }}
              onClick={(e) => {
                const clickPayload = e as { activePayload?: { payload: TimeSeriesPoint }[] };
                if (clickPayload?.activePayload?.[0]?.payload && onDrillDown) {
                  onDrillDown(clickPayload.activePayload[0].payload);
                }
              }}
            >
              <defs>
                {series.map((s, idx) => {
                  const color =
                    s.color || (idx === 0 ? "#2563eb" : idx === 1 ? "#0ea5e9" : "#16a34a");
                  return (
                    <linearGradient key={s.key} id={`fill-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={color} stopOpacity={0.25} />
                      <stop offset="95%" stopColor={color} stopOpacity={0.02} />
                    </linearGradient>
                  );
                })}
              </defs>

              <CartesianGrid strokeDasharray="3 3" stroke="#dde5dd" vertical={false} />

              <XAxis
                dataKey="timestamp"
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#000000", fontSize: 11, fontFamily: "Satoshi", fontWeight: 500 }}
                dy={6}
              />

              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: "#000000", fontSize: 11, fontFamily: "Satoshi", fontWeight: 500 }}
                tickFormatter={(val) => `${val}${unit ? ` ${unit}` : ""}`}
              />

              <Tooltip
                cursor={{
                  stroke: "#000000",
                  strokeWidth: 1,
                  strokeDasharray: "4 4",
                }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div className="rounded-md border border-[#dde5dd] bg-white p-2.5 font-sans text-xs shadow-none">
                      <div className="mb-1.5 border-b border-[#dde5dd] pb-1 font-bold text-black">
                        {label}
                      </div>
                      <div className="space-y-1">
                        {payload.map((item, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between gap-4 font-medium text-black"
                          >
                            <span className="flex items-center gap-1.5">
                              <span
                                className="size-2 rounded-[1px]"
                                style={{ backgroundColor: item.color }}
                              />
                              <span>{item.name}:</span>
                            </span>
                            <span className="font-bold text-black">
                              {item.value} {unit}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-2 border-t border-[#dde5dd] pt-1 text-[10px] font-semibold text-black">
                        Click to drill down
                      </div>
                    </div>
                  );
                }}
              />

              {threshold && (
                <ReferenceLine
                  y={threshold.value}
                  stroke={threshold.color || "#84cc16"}
                  strokeWidth={1.5}
                  strokeDasharray="4 4"
                />
              )}

              {series.map((s, idx) => {
                const color =
                  s.color || (idx === 0 ? "#2563eb" : idx === 1 ? "#0ea5e9" : "#16a34a");
                return (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.name}
                    stroke={color}
                    strokeWidth={2}
                    fill={`url(#fill-${s.key})`}
                    dot={{ r: 2.5, fill: color, strokeWidth: 0 }}
                    activeDot={{ r: 4, fill: color, stroke: "#ffffff", strokeWidth: 1 }}
                  />
                );
              })}
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Legend */}
        {series.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-4 border-t border-[#dde5dd] pt-2">
            {series.map((s, idx) => {
              const color = s.color || (idx === 0 ? "#2563eb" : idx === 1 ? "#0ea5e9" : "#16a34a");
              return (
                <div
                  key={s.key}
                  className="flex items-center gap-1.5 text-xs font-semibold text-black"
                >
                  <span className="size-2 rounded-[1px]" style={{ backgroundColor: color }} />
                  <span>{s.name}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ChartCard>
  );
}
