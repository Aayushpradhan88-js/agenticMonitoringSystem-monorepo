// End-to-end smoke test against a running stack (api + worker + postgres + mailpit).
//
//   bun scripts/smoke-test.ts                 # API_URL defaults to http://localhost:8080
//   bun scripts/smoke-test.ts --wait-alerts   # also waits for the worker to open an incident and email it
//
// It registers a throwaway org, so it is safe to run repeatedly against a dev database.

const API = process.env.API_URL ?? "http://localhost:8080";
const waitAlerts = process.argv.includes("--wait-alerts");

let cookie = "";
let failed = 0;

function ok(name: string, cond: unknown, detail?: unknown) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failed++;
    console.log(`  ✗ ${name}`, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400));
  }
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  const res = await fetch(API + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get("set-cookie");
  if (set?.startsWith("dp_session=")) cookie = set.split(";")[0]!;
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

const list = (j: any): any[] => (Array.isArray(j) ? j : (j?.items ?? j?.data ?? []));
const hex = (n: number) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
const nanos = (ms: number) => (BigInt(ms) * 1_000_000n).toString();

async function poll<T>(
  fn: () => Promise<T | undefined>,
  timeoutMs: number,
  everyMs = 3000,
): Promise<T | undefined> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const v = await fn();
    if (v) return v;
    await Bun.sleep(everyMs);
  }
  return undefined;
}

const run = Date.now().toString(36);
const email = `smoke-${run}@example.com`;

console.log(`Smoke test against ${API}\n`);

console.log("health");
ok("GET /healthz", (await call("GET", "/healthz")).status === 200);
const ready = await call("GET", "/readyz");
ok("GET /readyz database up", ready.status === 200 && ready.json?.database === "up", ready.json);

console.log("auth");
// Only the first sign-up on a fresh database becomes owner; later sign-ups join as
// member and cannot create API keys. On a used database pass an admin login instead.
const adminEmail = process.env.SMOKE_EMAIL;
if (adminEmail) {
  const login = await call("POST", "/api/v1/auth/login", {
    email: adminEmail,
    password: process.env.SMOKE_PASSWORD,
  });
  ok("login", login.status === 200, login);
} else {
  const reg = await call("POST", "/api/v1/auth/register", {
    name: "Smoke Test",
    email,
    password: "smoke-test-password-123",
    organizationName: `Smoke ${run}`,
  });
  ok("register", reg.status === 201 || reg.status === 200, reg);
}
ok("session cookie set", cookie !== "");
const meRes = await call("GET", "/api/v1/me");
ok(
  "GET /me",
  meRes.status === 200 && meRes.json?.user?.email === (adminEmail ?? email),
  meRes.json,
);
if (!["owner", "admin"].includes(meRes.json?.role)) {
  console.log(
    `\nSigned in as ${meRes.json?.role}; API keys need admin. Set SMOKE_EMAIL and SMOKE_PASSWORD to an admin account.`,
  );
  process.exit(1);
}
const saved = cookie;
cookie = "";
ok("unauthenticated /me is 401", (await call("GET", "/api/v1/me")).status === 401);
cookie = saved;

console.log("projects + api keys");
const proj = await call("POST", "/api/v1/projects", {
  name: `Smoke ${run}`,
  platform: "node",
  environment: "production",
});
ok("create project", proj.status === 201, proj);
const projectId = proj.json?.id;
const key = await call("POST", "/api/v1/api-keys", { projectId, name: "smoke" });
ok("create api key", key.status === 201 && String(key.json?.key ?? "").length > 10, key);
const apiKey: string = key.json?.key;
ok(
  "list projects",
  list((await call("GET", "/api/v1/projects")).json).some((p) => p.id === projectId),
);

console.log("OTLP ingest");
const traceId = hex(16);
const now = Date.now();
const res = {
  attributes: [
    { key: "service.name", value: { stringValue: "smoke-svc" } },
    { key: "service.version", value: { stringValue: "1.0.0" } },
    { key: "deployment.environment.name", value: { stringValue: "production" } },
  ],
};
const traces = {
  resourceSpans: [
    {
      resource: res,
      scopeSpans: [
        {
          scope: { name: "smoke" },
          spans: [
            {
              traceId,
              spanId: hex(8),
              name: "GET /users/:id",
              kind: 2,
              startTimeUnixNano: nanos(now - 850),
              endTimeUnixNano: nanos(now),
              status: { code: 2, message: "boom" },
              attributes: [
                { key: "http.request.method", value: { stringValue: "GET" } },
                { key: "http.route", value: { stringValue: "/users/:id" } },
                { key: "http.response.status_code", value: { intValue: "500" } },
                { key: "url.full", value: { stringValue: "https://smoke.local/users/42" } },
              ],
              events: [
                {
                  name: "exception",
                  timeUnixNano: nanos(now - 10),
                  attributes: [
                    { key: "exception.type", value: { stringValue: "TypeError" } },
                    {
                      key: "exception.message",
                      value: { stringValue: `smoke ${run}: cannot read properties of undefined` },
                    },
                    {
                      key: "exception.stacktrace",
                      value: {
                        stringValue:
                          "TypeError: cannot read properties of undefined\n    at getUser (/app/src/users.ts:12:7)\n    at handler (/app/src/server.ts:40:3)",
                      },
                    },
                  ],
                },
              ],
            },
            {
              traceId,
              spanId: hex(8),
              name: "SELECT users",
              kind: 3,
              startTimeUnixNano: nanos(now - 800),
              endTimeUnixNano: nanos(now - 100),
              attributes: [
                { key: "db.system.name", value: { stringValue: "postgresql" } },
                {
                  key: "db.query.text",
                  value: { stringValue: "SELECT * FROM users WHERE id = $1" },
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};
const noKey = await call("POST", "/otlp/v1/traces", traces);
ok("ingest without key is 401", noKey.status === 401, noKey);
const tr = await call("POST", "/otlp/v1/traces", traces, { "X-DP-Key": apiKey });
ok("POST /otlp/v1/traces", tr.status === 200, tr);
const logs = {
  resourceLogs: [
    {
      resource: res,
      scopeLogs: [
        {
          scope: { name: "smoke" },
          logRecords: [
            {
              timeUnixNano: nanos(now),
              severityNumber: 9,
              severityText: "INFO",
              body: { stringValue: "hello from smoke" },
            },
            {
              timeUnixNano: nanos(now),
              severityNumber: 17,
              severityText: "ERROR",
              body: { stringValue: "payment failed" },
              attributes: [
                { key: "exception.type", value: { stringValue: "PaymentError" } },
                { key: "exception.message", value: { stringValue: `smoke ${run}: card declined` } },
              ],
            },
          ],
        },
      ],
    },
  ],
};
const lg = await call("POST", "/otlp/v1/logs", logs, { Authorization: `Bearer ${apiKey}` });
ok("POST /otlp/v1/logs (Bearer)", lg.status === 200, lg);

console.log("errors + performance");
const errs = list((await call("GET", `/api/v1/errors?projectId=${projectId}`)).json);
const typeErr = errs.find((e) =>
  String(e.message ?? e.title ?? "").includes(`smoke ${run}: cannot`),
);
ok("TypeError grouped from span event", typeErr, errs);
ok(
  "PaymentError grouped from log record",
  errs.some((e) => String(e.message ?? e.title ?? "").includes(`smoke ${run}: card`)),
  errs,
);
if (typeErr) {
  const detail = await call("GET", `/api/v1/errors/${typeErr.id}`);
  ok("GET error detail", detail.status === 200, detail);
  const events = await call("GET", `/api/v1/errors/${typeErr.id}/events`);
  ok("GET error events", events.status === 200 && list(events.json).length >= 1, events);
  ok("resolve error", (await call("POST", `/api/v1/errors/${typeErr.id}/resolve`)).status < 300);
}
const routes = await call("GET", `/api/v1/performance/routes?projectId=${projectId}`);
ok(
  "slow routes include /users/:id",
  routes.status === 200 && JSON.stringify(routes.json).includes("/users/:id"),
  routes,
);
const queries = await call("GET", `/api/v1/performance/queries?projectId=${projectId}`);
ok(
  "slow queries include SELECT",
  queries.status === 200 && JSON.stringify(queries.json).includes("SELECT"),
  queries,
);
ok(
  "performance timeseries",
  (await call("GET", `/api/v1/performance/timeseries?projectId=${projectId}`)).status === 200,
);
ok("overview", (await call("GET", "/api/v1/overview")).status === 200);

console.log("monitors");
const mon = await call("POST", "/api/v1/monitors", {
  projectId,
  name: `smoke-down-${run}`,
  type: "http",
  url: "http://127.0.0.1:9/never-up",
  method: "GET",
  intervalSeconds: 30,
  timeoutMs: 2000,
});
ok("create monitor", mon.status === 201, mon);
const monitorId = mon.json?.id;
ok("get monitor", (await call("GET", `/api/v1/monitors/${monitorId}`)).status === 200);
ok("pause monitor", (await call("POST", `/api/v1/monitors/${monitorId}/pause`)).status === 200);
ok("resume monitor", (await call("POST", `/api/v1/monitors/${monitorId}/resume`)).status === 200);
const hbMon = await call("POST", "/api/v1/monitors", {
  projectId,
  name: `smoke-hb-${run}`,
  type: "heartbeat",
  intervalSeconds: 60,
});
ok("create heartbeat monitor", hbMon.status === 201, hbMon);
const hbUrl: string | undefined = hbMon.json?.heartbeatUrl ?? hbMon.json?.config?.heartbeatUrl;
const hbToken = hbUrl?.split("/hb/")[1] ?? hbMon.json?.heartbeatToken;
if (hbToken) ok("heartbeat ping", (await call("POST", `/hb/${hbToken}`)).status < 300);
else ok("heartbeat url returned", false, hbMon.json);

console.log("alerting");
const ch = await call("POST", "/api/v1/channels", {
  name: "smoke email",
  type: "email",
  destination: email,
});
ok("create email channel", ch.status === 201, ch);
const rule = await call("POST", "/api/v1/alert-rules", {
  projectId,
  monitorId,
  name: `smoke downtime ${run}`,
  metric: "downtime",
  operator: ">",
  threshold: 0,
  durationSeconds: 0,
  cooldownSeconds: 300,
  severity: "critical",
  enabled: true,
  channels: [ch.json?.id],
});
ok("create downtime alert rule", rule.status === 201, rule);
const spike = await call("POST", "/api/v1/alert-rules", {
  projectId,
  name: `smoke error spike ${run}`,
  metric: "error_spike",
  operator: ">=",
  threshold: 1,
  durationMinutes: 5,
  cooldownMinutes: 30,
  severity: "warning",
  enabled: true,
  channels: [ch.json?.id],
});
ok("create error-spike alert rule", spike.status === 201, spike);
ok("list alert rules", list((await call("GET", "/api/v1/alert-rules")).json).length >= 2);
const test = await call("POST", `/api/v1/channels/${ch.json?.id}/test`);
ok("test channel", test.status < 300, test);

if (waitAlerts) {
  console.log("worker (waits up to 3 minutes)");
  const inc = await poll(async () => {
    const all = list((await call("GET", "/api/v1/incidents")).json);
    return all.find(
      (i) => i.monitorId === monitorId || String(i.title ?? "").includes(`smoke-down-${run}`),
    );
  }, 90_000);
  ok("monitor incident opened by worker", inc);
  const spikeInc = await poll(async () => {
    const all = list((await call("GET", "/api/v1/incidents")).json);
    return all.find((i) => String(i.title ?? "").includes(`smoke error spike ${run}`));
  }, 90_000);
  ok("error-spike incident opened by evaluator", spikeInc);
  if (inc) {
    ok(
      "acknowledge incident",
      (await call("POST", `/api/v1/incidents/${inc.id}/acknowledge`)).status < 300,
    );
    ok(
      "comment incident",
      (await call("POST", `/api/v1/incidents/${inc.id}/comments`, { body: "smoke" })).status < 300,
    );
    // Delivery is checked through alert logs so this works with mailpit or a real SMTP server.
    const sent = await poll(async () => {
      const logs = list((await call("GET", "/api/v1/alert-logs")).json);
      return logs.find((l) => l.incidentId === inc.id && l.deliveryStatus === "sent");
    }, 90_000);
    ok("downtime alert delivered (alert log 'sent')", sent);
  }
}

console.log("cleanup");
ok("delete monitor", (await call("DELETE", `/api/v1/monitors/${monitorId}`)).status < 300);
ok("logout", (await call("POST", "/api/v1/auth/logout")).status < 300);

console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
