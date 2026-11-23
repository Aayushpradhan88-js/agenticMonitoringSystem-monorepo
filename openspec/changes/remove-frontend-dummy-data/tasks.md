# Tasks

## 1. Clean up Overview Outage Strip

- [x] 1.1 Remove hardcoded slow (38, 39) and outage (46, 47) indices from `DashboardOverviewClient` in `apps/web/src/components/dashboard/overview-client.tsx`, deriving intervals from real system state.

## 2. Clean up UptimeBar Fallback Segments

- [x] 2.1 Remove hardcoded `2026-09-*` dates and fake outages (day 12 slow, day 24 down) in `apps/web/src/components/shared/uptime-bar.tsx`, replacing with dynamic calendar days ending today and status reflecting real uptime.

## 3. Verification

- [x] 3.1 Run TypeScript typecheck / build on `apps/web` to verify everything compiles cleanly without errors.
