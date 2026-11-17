export type OrgPlan = "free" | "team" | "business" | "enterprise";

export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: OrgPlan;
  createdAt: string;
}

export type ProjectEnvironment = "production" | "staging" | "development";
export type ProjectStatus = "healthy" | "degraded" | "down";

export interface Project {
  id: string;
  orgId: string;
  name: string;
  slug: string;
  environment: ProjectEnvironment;
  description: string;
  apiKey: string;
  monitorsCount: number;
  openIncidentsCount: number;
  status: ProjectStatus;
  lastEventAt: string | null;
  createdAt: string;
}

export type MonitorMethod = "GET" | "POST" | "PUT" | "HEAD";
export type MonitorStatus = "up" | "slow" | "down" | "paused";

export interface MonitorHeader {
  key: string;
  value: string;
}

export interface Monitor {
  id: string;
  orgId: string;
  projectId: string;
  projectName: string;
  name: string;
  url: string;
  method: MonitorMethod;
  intervalMinutes: 1 | 5 | 10 | 30;
  timeoutSeconds: number;
  expectedStatusCode: number;
  keyword?: string;
  headers: MonitorHeader[];
  status: MonitorStatus;
  uptime30d: number;
  uptime7d: number;
  uptime24h: number;
  avgResponseTime: number;
  sslExpiryDays: number | null;
  lastCheckedAt: string | null;
  heartbeatUrl?: string | null;
  alertRuleId?: string | null;
  createdAt: string;
}

export interface Check {
  id: string;
  monitorId: string;
  timestamp: string;
  status: "up" | "slow" | "down";
  responseTime: number;
  statusCode: number;
  errorMessage?: string | null;
}

export type IncidentStatus = "open" | "resolved";

export interface IncidentTimelineEvent {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  type: "failed" | "opened" | "alert" | "recovered" | "acknowledged" | "resolved" | "comment";
}

export interface Incident {
  id: string;
  orgId: string;
  projectId: string;
  projectName: string;
  monitorId: string | null;
  monitorName: string;
  title: string;
  severity: string;
  cause: string;
  startedAt: string;
  resolvedAt: string | null;
  duration: string;
  status: IncidentStatus;
  timeline: IncidentTimelineEvent[];
}

export type ErrorStatus = "unresolved" | "resolved" | "ignored";

export interface ErrorGroup {
  id: string;
  orgId: string;
  projectId: string;
  projectName: string;
  environment: string;
  message: string;
  exceptionType: string;
  occurrences: number;
  usersAffected: number;
  firstSeenAt: string;
  lastSeenAt: string;
  status: ErrorStatus;
  stackTrace: string;
  request: {
    method: string;
    url: string;
    headers: Record<string, string>;
    userAgent?: string;
  };
}

export interface ErrorEvent {
  id: string;
  groupId: string;
  timestamp: string;
  release: string;
  user: string;
  browser: string;
}

export interface SlowRoute {
  id: string;
  orgId: string;
  projectId: string;
  projectName: string;
  method: "GET" | "POST" | "PUT" | "DELETE";
  route: string;
  requestCount: number;
  p50: number;
  p95: number;
  p99: number;
  errorRate: number;
}

export interface SlowQuery {
  id: string;
  orgId: string;
  projectId: string;
  projectName: string;
  query: string;
  avgDuration: number;
  maxDuration: number;
  count: number;
  route: string;
}

export type AlertMetric =
  "downtime" | "p95_response_time" | "slow_query" | "error_spike" | "ssl_expiry";

export type AlertOperator = ">" | ">=" | "<" | "==";

export interface AlertRule {
  id: string;
  orgId: string;
  projectId: string; // or "all"
  name: string;
  metric: AlertMetric;
  operator: AlertOperator;
  threshold: number;
  unit: string;
  durationMinutes: number;
  cooldownMinutes: number;
  channels: string[];
  enabled: boolean;
  createdAt: string;
}

export interface Channel {
  id: string;
  orgId: string;
  name: string;
  type: "email" | "slack" | "webhook";
  destination: string;
  status: "active" | "unverified" | "disabled";
  createdAt: string;
}

export interface AlertLog {
  id: string;
  orgId: string;
  ruleId: string;
  ruleName: string;
  projectId: string;
  projectName: string;
  channel: string;
  deliveryStatus: "sent" | "failed";
  message: string;
  timestamp: string;
}

export type MemberRole = "owner" | "admin" | "member" | "viewer";

export interface Member {
  id: string;
  orgId: string;
  name: string;
  email: string;
  role: MemberRole;
  avatar: string;
  joinedAt: string;
}

export interface ApiKey {
  id: string;
  orgId: string;
  projectId: string;
  projectName: string;
  key: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface TimeSeriesPoint {
  timestamp: string;
  [key: string]: number | string;
}

export interface AIInsight {
  id: string;
  kind: "incident_summary" | "route_tips";
  status: "pending" | "completed" | "failed";
  content: string | null;
  error: string | null;
  model: string;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number | null;
  createdAt: string;
  completedAt: string | null;
}

export interface AIInsightResponse {
  enabled: boolean;
  insight: AIInsight | null;
}

export interface LLMModelUsage {
  projectId: string;
  projectName: string;
  system: string;
  model: string;
  calls: number;
  errorRate: number;
  inputTokens: number;
  outputTokens: number;
  avgMs: number;
  p95Ms: number;
}

export interface LLMCall {
  timestamp: string;
  projectName: string;
  service: string;
  traceId: string;
  system: string;
  model: string;
  operation: string;
  durationMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  error: boolean;
}

export interface LLMUsage {
  models: LLMModelUsage[];
  calls: LLMCall[];
}
