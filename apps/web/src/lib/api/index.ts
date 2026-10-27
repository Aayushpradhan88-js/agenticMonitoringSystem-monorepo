import {
  mockOrganization,
  mockProjects,
  mockMonitors,
  mockChecks,
  mockIncidents,
  mockErrorGroups,
  mockSlowRoutes,
  mockSlowQueries,
  mockAlertRules,
  mockChannels,
  mockAlertLogs,
  mockMembers,
  mockApiKeys,
  mockResponseTimeSeries,
  mockMonitorResponseTimes,
  mockEmptyTimeSeries,
} from "@/lib/mock";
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
} from "@/types";

export interface FilterParams {
  projectId?: string;
  timeRange?: string;
  status?: string;
}

export async function getOrganization(): Promise<Organization> {
  return mockOrganization;
}

export async function getProjects(): Promise<Project[]> {
  return [...mockProjects];
}

export async function getProjectById(id: string): Promise<Project | null> {
  const p = mockProjects.find((proj) => proj.id === id || proj.slug === id);
  return p ? { ...p } : null;
}

export async function getMonitors(filters?: FilterParams): Promise<Monitor[]> {
  let list = [...mockMonitors];
  if (filters?.projectId && filters.projectId !== "all") {
    list = list.filter((m) => m.projectId === filters.projectId);
  }
  if (filters?.status && filters.status !== "all") {
    list = list.filter((m) => m.status === filters.status);
  }
  return list;
}

export async function getMonitorById(id: string): Promise<Monitor | null> {
  const m = mockMonitors.find((mon) => mon.id === id);
  return m ? { ...m } : null;
}

export async function getMonitorChecks(monitorId: string): Promise<Check[]> {
  return mockChecks.filter((c) => c.monitorId === monitorId);
}

export async function getIncidents(filters?: FilterParams): Promise<Incident[]> {
  let list = [...mockIncidents];
  if (filters?.projectId && filters.projectId !== "all") {
    list = list.filter((inc) => inc.projectId === filters.projectId);
  }
  if (filters?.status && filters.status !== "all") {
    list = list.filter((inc) => inc.status === filters.status);
  }
  return list;
}

export async function getIncidentById(id: string): Promise<Incident | null> {
  const inc = mockIncidents.find((i) => i.id === id);
  return inc ? { ...inc } : null;
}

export async function getErrorGroups(filters?: FilterParams): Promise<ErrorGroup[]> {
  let list = [...mockErrorGroups];
  if (filters?.projectId && filters.projectId !== "all") {
    list = list.filter((e) => e.projectId === filters.projectId);
  }
  if (filters?.status && filters.status !== "all") {
    list = list.filter((e) => e.status === filters.status);
  }
  return list;
}

export async function getErrorGroupById(id: string): Promise<ErrorGroup | null> {
  const err = mockErrorGroups.find((e) => e.id === id);
  return err ? { ...err } : null;
}

export async function getSlowRoutes(filters?: FilterParams): Promise<SlowRoute[]> {
  let list = [...mockSlowRoutes];
  if (filters?.projectId && filters.projectId !== "all") {
    list = list.filter((r) => r.projectId === filters.projectId);
  }
  return list;
}

export async function getSlowQueries(filters?: FilterParams): Promise<SlowQuery[]> {
  let list = [...mockSlowQueries];
  if (filters?.projectId && filters.projectId !== "all") {
    list = list.filter((q) => q.projectId === filters.projectId);
  }
  return list;
}

export async function getAlertRules(filters?: FilterParams): Promise<AlertRule[]> {
  let list = [...mockAlertRules];
  if (filters?.projectId && filters.projectId !== "all") {
    list = list.filter((r) => r.projectId === filters.projectId || r.projectId === "all");
  }
  return list;
}

export async function getChannels(): Promise<Channel[]> {
  return [...mockChannels];
}

export async function getAlertLogs(filters?: FilterParams): Promise<AlertLog[]> {
  let list = [...mockAlertLogs];
  if (filters?.projectId && filters.projectId !== "all") {
    list = list.filter((l) => l.projectId === filters.projectId);
  }
  return list;
}

export async function getMembers(): Promise<Member[]> {
  return [...mockMembers];
}

export async function getApiKeys(): Promise<ApiKey[]> {
  return [...mockApiKeys];
}

export async function getPerformanceTimeSeries(filters?: FilterParams): Promise<TimeSeriesPoint[]> {
  void filters;
  return mockResponseTimeSeries;
}

export async function getMonitorTimeSeries(monitorId: string): Promise<TimeSeriesPoint[]> {
  void monitorId;
  return mockMonitorResponseTimes;
}

export async function getEmptyTimeSeries(): Promise<TimeSeriesPoint[]> {
  return mockEmptyTimeSeries;
}

export async function getOverviewStats(projectId?: string) {
  const monitors = await getMonitors({ projectId });
  const openIncidents = (await getIncidents({ projectId, status: "open" })).length;
  const up = monitors.filter((m) => m.status === "up").length;
  const down = monitors.filter((m) => m.status === "down").length;
  const slow = monitors.filter((m) => m.status === "slow").length;
  const paused = monitors.filter((m) => m.status === "paused").length;

  return {
    totalMonitors: monitors.length,
    upMonitors: up,
    downMonitors: down,
    slowMonitors: slow,
    pausedMonitors: paused,
    openIncidents,
  };
}
