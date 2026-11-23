# Proposal

## Why

The frontend dashboard currently displays hardcoded mock data in several UI elements:
1. An outage timeline strip in `DashboardOverviewClient` that hardcodes interval 38/39 as slow and 46/47 as down.
2. A 30-day uptime bar fallback in `UptimeBar` that hardcodes September 2026 dates (`2026-09-*`) and artificial failures on day 12 and day 24.
3. Empty chart series passed to exception and slow query count cards on the overview page.

This dummy data misleads users with fake downtime and arbitrary dates, giving the false impression of system failures or unintegrated mock state.

## What Changes

- **Remove hardcoded outage strip intervals**: Update `DashboardOverviewClient` outage timeline strip so intervals are computed from actual `timeSeries` data or reflect real current operational status without fabricated slow/outage indices.
- **Remove hardcoded fallback dates and failures in `UptimeBar`**: Dynamically compute default segments based on actual historical check data / monitor uptime and dynamic calendar dates ending at the current date (`new Date()`), eliminating fake `2026-09` dates and fake outage indices.
- **Provide clean empty state handling for overview charts**: Ensure charts with no telemetry data gracefully show a helpful informative empty state.

## Capabilities

### New Capabilities
None. (Pure UI telemetry visualization cleanup and bugfix).

### Modified Capabilities
None.

## Impact

- `apps/web/src/components/dashboard/overview-client.tsx`
- `apps/web/src/components/shared/uptime-bar.tsx`
- `apps/web/src/components/monitors/monitor-detail-client.tsx`
No backend or API changes are required.
