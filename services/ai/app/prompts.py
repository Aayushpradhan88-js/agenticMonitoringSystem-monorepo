"""Prompts. Inputs are summarised into compact text so small local models stay on track."""

from .schemas import IncidentInput, RouteInput

INCIDENT_SYSTEM = """You are an SRE assistant for an internal monitoring tool.
Write a short incident summary for developers in Markdown with exactly these sections:
**What happened**, **Impact**, **Likely cause**, **Next steps**.
Use only the facts given. If something is unknown, say so instead of guessing.
Keep it under 180 words. Next steps are 2-4 concrete bullet points."""

ROUTE_SYSTEM = """You are a backend performance expert.
Given latency statistics for one API route and its slowest child operations, give the
3 most useful optimisation tips as a Markdown numbered list. Each tip: one bold title line,
then 1-2 sentences that reference the specific span or query it is about.
Typical fixes: missing indexes, N+1 queries, caching, pagination, parallelising calls,
moving work to background jobs. Use only the data given; do not invent tables or endpoints.
Keep it under 200 words."""


def _duration(inc: IncidentInput) -> str:
    if not inc.resolved_at:
        return "still open"
    seconds = int((inc.resolved_at - inc.started_at).total_seconds())
    if seconds < 120:
        return f"{seconds} seconds"
    if seconds < 7200:
        return f"{seconds // 60} minutes"
    return f"{seconds / 3600:.1f} hours"


def incident_prompt(inc: IncidentInput) -> str:
    lines = [
        f"Incident: {inc.title}",
        f"Severity: {inc.severity or 'unknown'}; status: {inc.status or 'unknown'}",
        f"Started: {inc.started_at.isoformat()}; duration: {_duration(inc)}",
    ]
    if inc.project:
        lines.append(f"Project: {inc.project}")
    if inc.monitor:
        lines.append(f"Monitor: {inc.monitor} {inc.monitor_url}".rstrip())
    if inc.cause:
        lines.append(f"Recorded cause: {inc.cause}")
    if inc.timeline:
        lines.append("Timeline:")
        lines += [f"- {e.at.isoformat()} [{e.type}] {e.message}" for e in inc.timeline[-25:]]
    if inc.recent_errors:
        lines.append("Errors seen in the project during the incident:")
        lines += [
            f"- {e.exception_type}: {e.message[:200]} (x{e.count}{', at ' + e.culprit if e.culprit else ''})"
            for e in inc.recent_errors[:10]
        ]
    return "\n".join(lines)


def route_prompt(r: RouteInput) -> str:
    def ms(v: float | None) -> str:
        return "n/a" if v is None else f"{v:.0f} ms"

    lines = [
        f"Route: {r.method} {r.route}" + (f" (service {r.service})" if r.service else ""),
        f"Requests: {r.count}; p50 {ms(r.p50_ms)}, p95 {ms(r.p95_ms)}, p99 {ms(r.p99_ms)}",
    ]
    if r.error_rate is not None:
        lines.append(f"Error rate: {r.error_rate:.1f}%")
    if r.slow_spans:
        lines.append("Slowest child operations in slow requests (avg duration, occurrences):")
        for s in r.slow_spans[:15]:
            what = f"{s.kind} span '{s.name}'"
            if s.db_statement:
                what += f" running SQL: {s.db_statement[:300]}"
            lines.append(f"- {what}: {s.duration_ms:.0f} ms x{s.count}")
    else:
        lines.append("No child spans were recorded, so only route-level timing is known.")
    return "\n".join(lines)
