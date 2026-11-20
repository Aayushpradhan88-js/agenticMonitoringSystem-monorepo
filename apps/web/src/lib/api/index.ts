import "server-only";
import { format } from "date-fns";
import { apiGet, orNull } from "./server";
import {
  Organization,
  Project,
  Monitor,
  Check,
  Incident,
  ErrorGroup,
  SlowRoute,
  SlowQuery,
  AlertRule,
  Channel,
  AlertLog,
  Member,
  ApiKey,
  TimeSeriesPoint,
  LLMUsage,
} from "@/types";

// Data access for Server Components. Every function calls the Go API with the
// user's session; the shapes below adapt the few places where the API returns
// null (no data yet) to what the UI components expect.

export interface FilterParams {
  projectId?: string;
  timeRange?: string;
  status?: string;
}

type ApiMonitor = Omit<Monitor, "uptime30d" | "uptime7d" | "uptime24h" | "avgResponseTime"> & {
  uptime30d: number | null;
  uptime7d: number | null;
  uptime24h: number | null;
  avgResponseTime: number | null;
  lastResponseMs: number | null;
};

type ApiIncident = Omit<Incident, "monitorName" | "status"> & {
  monitorName: string | null;
  ruleName: string | null;
  status: "open" | "acknowledged" | "resolved";
};

type ApiCheck = Omit<Check, "responseTime" | "statusCode"> & {
  responseTime: number | null;
  statusCode: number | null;
};

const toMonitor = (m: ApiMonitor): Monitor => ({
  ...m,
  uptime30d: m.uptime30d ?? 100,
  uptime7d: m.uptime7d ?? 100,
  uptime24h: m.uptime24h ?? 100,
  avgResponseTime: m.avgResponseTime ?? m.lastResponseMs ?? 0,
  keyword: m.keyword ?? undefined,
});

const toIncident = (i: ApiIncident): Incident => ({
  ...i,
  monitorName: i.monitorName ?? i.ruleName ?? i.title,
  // The UI has no separate "acknowledged" state; it is still an open incident.
  status: i.status === "resolved" ? "resolved" : "open",
});

const toCheck = (c: ApiCheck): Check => ({
  ...c,
  responseTime: c.responseTime ?? 0,
  statusCode: c.statusCode ?? 0,
});

// Chart x-axis labels: time of day for short ranges, date for long ones.
function toSeries(points: TimeSeriesPoint[], range?: string): TimeSeriesPoint[] {
  const pattern = range === "7d" || range === "30d" ? "MMM d" : "HH:mm";
  return points.map((p) => ({ ...p, timestamp: format(new Date(p.timestamp), pattern) }));
}

export async function getOrganization(): Promise<Organization> {
  return apiGet<Organization>("/organization");
}

export async function getProjects(): Promise<Project[]> {
  return apiGet<Project[]>("/projects");
}

export async function getProjectById(id: string): Promise<Project | null> {
  return orNull(apiGet<Project>(`/projects/${encodeURIComponent(id)}`));
}

export async function getMonitors(filters?: FilterParams): Promise<Monitor[]> {
  const list = await apiGet<ApiMonitor[]>("/monitors", {
    projectId: filters?.projectId,
    status: filters?.status,
  });
  return list.map(toMonitor);
}

export async function getMonitorById(id: string): Promise<Monitor | null> {
  const m = await orNull(apiGet<ApiMonitor>(`/monitors/${encodeURIComponent(id)}`));
  return m ? toMonitor(m) : null;
}

export async function getMonitorChecks(monitorId: string): Promise<Check[]> {
  const list = await apiGet<ApiCheck[]>(`/monitors/${encodeURIComponent(monitorId)}/checks`, {
    limit: "100",
  });
  return list.map(toCheck);
}

export async function getIncidents(
  filters?: FilterParams & { monitorId?: string },
): Promise<Incident[]> {
  const list = await apiGet<ApiIncident[]>("/incidents", {
    projectId: filters?.projectId,
    status: filters?.status,
    monitorId: filters?.monitorId,
  });
  return list.map(toIncident);
}

export async function getIncidentById(id: string): Promise<Incident | null> {
  const inc = await orNull(apiGet<ApiIncident>(`/incidents/${encodeURIComponent(id)}`));
  return inc ? toIncident(inc) : null;
}

export async function getErrorGroups(filters?: FilterParams): Promise<ErrorGroup[]> {
  return apiGet<ErrorGroup[]>("/errors", {
    projectId: filters?.projectId,
    status: filters?.status,
  });
}

export async function getErrorGroupById(id: string): Promise<ErrorGroup | null> {
  return orNull(apiGet<ErrorGroup>(`/errors/${encodeURIComponent(id)}`));
}

export async function getErrorTimeSeries(id: string, range?: string): Promise<TimeSeriesPoint[]> {
  const points = await apiGet<TimeSeriesPoint[]>(`/errors/${encodeURIComponent(id)}/timeseries`, {
    range,
  });
  return toSeries(points, range);
}

export async function getSlowRoutes(filters?: FilterParams): Promise<SlowRoute[]> {
  return apiGet<SlowRoute[]>("/performance/routes", {
    projectId: filters?.projectId,
    range: filters?.timeRange,
  });
}

export async function getSlowQueries(filters?: FilterParams): Promise<SlowQuery[]> {
  return apiGet<SlowQuery[]>("/performance/queries", {
    projectId: filters?.projectId,
    range: filters?.timeRange,
  });
}

export async function getLLMUsage(filters?: FilterParams): Promise<LLMUsage> {
  return apiGet<LLMUsage>("/llm/usage", {
    projectId: filters?.projectId,
    range: filters?.timeRange,
  });
}

export async function getAlertRules(filters?: FilterParams): Promise<AlertRule[]> {
  return apiGet<AlertRule[]>("/alert-rules", { projectId: filters?.projectId });
}

export async function getChannels(): Promise<Channel[]> {
  return apiGet<Channel[]>("/channels");
}

export async function getAlertLogs(filters?: FilterParams): Promise<AlertLog[]> {
  const logs = await apiGet<
    (Omit<AlertLog, "projectId" | "ruleId"> & { projectId: string | null; ruleId: string | null })[]
  >("/alert-logs", { projectId: filters?.projectId });
  return logs.map((l) => ({ ...l, projectId: l.projectId ?? "", ruleId: l.ruleId ?? "" }));
}

export async function getMembers(): Promise<Member[]> {
  return apiGet<Member[]>("/members");
}

export async function getApiKeys(): Promise<ApiKey[]> {
  return apiGet<ApiKey[]>("/api-keys");
}

export async function getPerformanceTimeSeries(filters?: FilterParams): Promise<TimeSeriesPoint[]> {
  const points = await apiGet<TimeSeriesPoint[]>("/performance/timeseries", {
    projectId: filters?.projectId,
    range: filters?.timeRange,
  });
  return toSeries(points, filters?.timeRange);
}

export async function getMonitorTimeSeries(
  monitorId: string,
  range?: string,
): Promise<TimeSeriesPoint[]> {
  const points = await apiGet<TimeSeriesPoint[]>(
    `/monitors/${encodeURIComponent(monitorId)}/timeseries`,
    { range },
  );
  return toSeries(points, range);
}

export async function getEmptyTimeSeries(): Promise<TimeSeriesPoint[]> {
  return [];
}

export interface CurrentUser {
  user: { id: string; name: string; email: string; avatar: string | null };
  organization: Organization;
  role: Member["role"];
}

export async function getCurrentUser(): Promise<CurrentUser> {
  return apiGet<CurrentUser>("/me");
}

export async function getOverviewStats(projectId?: string) {
  return apiGet<{
    totalMonitors: number;
    upMonitors: number;
    downMonitors: number;
    slowMonitors: number;
    pausedMonitors: number;
    openIncidents: number;
    unresolvedErrors: number;
  }>("/overview", { projectId });
}
