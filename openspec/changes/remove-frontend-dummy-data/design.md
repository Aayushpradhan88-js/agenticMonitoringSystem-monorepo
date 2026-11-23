# Design

## Context

See `proposal.md` for motivation. The frontend has mock indices in `overview-client.tsx` and fake hardcoded September 2026 dates with artificial failures in `uptime-bar.tsx`.

## Goals / Non-Goals

**Goals:**
- Eliminate hardcoded arbitrary failure indices (index 38, 39, 46, 47) in `overview-client.tsx`.
- Connect the outage timeline strip to actual status or real data points: if active outages exist (`stats.downMonitors > 0`), reflect down state for the most recent intervals; otherwise display operational state across all intervals with accurate tooltips.
- Eliminate fake September 2026 dates (`2026-09-*`) and fake outages (day 12 slow, day 24 down) in `uptime-bar.tsx`.
- Dynamically generate historical dates counting back from the current date (`new Date()`) and default segment status based on the monitor's actual uptime percentage or check history.
- Ensure overview empty chart cards render a clean, standard empty state without mock expectations.

**Non-Goals:**
- Altering the backend API schema or TimescaleDB query structures.

## Decisions

### Decision 1: Dynamic Outage Strip Intervals in `overview-client.tsx`
- **Choice**: If `hasOutage` is true (`stats.downMonitors > 0`), mark only the recent intervals (e.g. the last 2 intervals representing the current active state) as down (`#dc2626`), and remove the artificial slow indices 38 & 39 entirely. If no outage, render operational (`#16a34a`) across all intervals.
- **Alternative considered**: Removing the strip entirely. Kept because it provides a visual 24h operational status indicator, but cleansed of hardcoded fake history.

### Decision 2: Realistic Dynamic Date Generation in `UptimeBar`
- **Choice**: When `segments` is not provided, generate segments for the past `count` days counting back from today (`new Date()`). Format dates with the current month and day (e.g., `format(subDays(new Date(), count - 1 - i), 'yyyy-MM-dd')` or `Intl.DateTimeFormat`). Derive segment status from `uptimePercentage` (e.g. if `uptimePercentage >= 99`, all operational; if degraded, mark recent intervals).
- **Alternative considered**: Requiring `segments` to be passed from the backend. Since the backend `timeseries` endpoint returns variable buckets (hourly/daily depending on range), having `UptimeBar` cleanly format actual calendar dates without mock days ensures resilience even if check history is sparse.

## Risks / Trade-offs

- *Sparse check history on newly added monitors* → Mitigation: default to operational state with real current calendar dates.
