import json

import httpx
from fastapi.testclient import TestClient

from app.main import create_app
from app.ollama import Ollama

INCIDENT = {
    "title": "api-health is down",
    "cause": "HTTP 503",
    "severity": "critical",
    "status": "resolved",
    "startedAt": "2026-11-03T10:00:00Z",
    "resolvedAt": "2026-11-03T10:12:00Z",
    "monitor": "api-health",
    "monitorUrl": "https://api.example.com/health",
    "timeline": [{"type": "opened", "message": "HTTP 503", "at": "2026-11-03T10:00:00Z"}],
    "recentErrors": [{"exceptionType": "ConnectionError", "message": "db pool exhausted", "count": 41}],
}


def fake_ollama(handler):
    return Ollama("http://ollama.test", "test-model", transport=httpx.MockTransport(handler))


def ok_handler(seen: list):
    def handler(req: httpx.Request) -> httpx.Response:
        if req.url.path == "/api/tags":
            return httpx.Response(200, json={"models": []})
        seen.append(json.loads(req.content))
        return httpx.Response(200, json={"model": "test-model", "message": {"content": "**What happened** ..."}, "prompt_eval_count": 120, "eval_count": 80})

    return handler


def test_incident_summary_builds_prompt_and_returns_usage():
    seen: list = []
    with TestClient(create_app(fake_ollama(ok_handler(seen)), token="")) as client:
        res = client.post("/v1/incident-summary", json=INCIDENT)
    assert res.status_code == 200
    body = res.json()
    assert body["content"].startswith("**What happened**")
    assert body["inputTokens"] == 120 and body["outputTokens"] == 80 and body["model"] == "test-model"
    prompt = seen[0]["messages"][1]["content"]
    assert "duration: 12 minutes" in prompt
    assert "ConnectionError: db pool exhausted (x41)" in prompt
    assert seen[0]["stream"] is False


def test_route_tips_includes_slow_queries():
    seen: list = []
    route = {
        "method": "GET",
        "route": "/courses/:id",
        "count": 900,
        "p95Ms": 1840,
        "slowSpans": [{"name": "pg.query", "kind": "client", "durationMs": 1500, "dbStatement": "SELECT * FROM lessons WHERE course_id = $1", "count": 12}],
    }
    with TestClient(create_app(fake_ollama(ok_handler(seen)), token="")) as client:
        assert client.post("/v1/route-tips", json=route).status_code == 200
    prompt = seen[0]["messages"][1]["content"]
    assert "p95 1840 ms" in prompt and "SELECT * FROM lessons" in prompt


def test_token_is_required_when_configured():
    with TestClient(create_app(fake_ollama(ok_handler([])), token="s3cret")) as client:
        assert client.post("/v1/incident-summary", json=INCIDENT).status_code == 401
        assert client.post("/v1/incident-summary", json=INCIDENT, headers={"X-AI-Token": "s3cret"}).status_code == 200


def test_missing_model_is_a_clear_502():
    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(404, json={"error": "model not found"})

    with TestClient(create_app(fake_ollama(handler), token="")) as client:
        res = client.post("/v1/incident-summary", json=INCIDENT)
    assert res.status_code == 502
    assert "ollama pull test-model" in res.json()["detail"]


def test_unreachable_ollama_reports_down_in_health():
    def handler(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    with TestClient(create_app(fake_ollama(handler), token="")) as client:
        assert client.get("/healthz").json()["ollama"] == "down"
        assert client.post("/v1/incident-summary", json=INCIDENT).status_code == 502
