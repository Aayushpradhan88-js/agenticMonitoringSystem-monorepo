"""Request and response bodies. Field names match the Go worker's JSON (camelCase)."""

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class TimelineEvent(Model):
    type: str
    message: str
    at: datetime


class RecentError(Model):
    exception_type: str
    message: str
    count: int = 0
    culprit: str = ""


class IncidentInput(Model):
    title: str
    cause: str = ""
    severity: str = ""
    status: str = ""
    started_at: datetime
    resolved_at: datetime | None = None
    project: str = ""
    monitor: str = ""
    monitor_url: str = ""
    timeline: list[TimelineEvent] = Field(default_factory=list)
    recent_errors: list[RecentError] = Field(default_factory=list)


class SlowSpan(Model):
    name: str
    kind: str = ""
    duration_ms: float
    db_statement: str | None = None
    count: int = 1


class RouteInput(Model):
    method: str
    route: str
    service: str = ""
    count: int = 0
    p50_ms: float | None = None
    p95_ms: float | None = None
    p99_ms: float | None = None
    error_rate: float | None = None
    slow_spans: list[SlowSpan] = Field(default_factory=list)


class Insight(Model):
    content: str
    model: str
    input_tokens: int | None = None
    output_tokens: int | None = None
    latency_ms: int
