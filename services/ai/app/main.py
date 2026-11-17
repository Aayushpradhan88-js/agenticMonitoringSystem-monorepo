"""DP 24x7 AI service: incident summaries and slow-route tips from a local Ollama model.

Only the Go worker calls this service, on the internal Docker network. It is stateless:
the worker gathers context from the database, posts it here and stores the answer.
"""

import hmac
import logging
import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException

from .ollama import Ollama, OllamaError
from .prompts import INCIDENT_SYSTEM, ROUTE_SYSTEM, incident_prompt, route_prompt
from .schemas import IncidentInput, Insight, RouteInput

log = logging.getLogger("dp-ai")


def create_app(ollama: Ollama | None = None, token: str | None = None) -> FastAPI:
    token = token if token is not None else os.getenv("AI_SERVICE_TOKEN", "")

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.ollama = ollama or Ollama(
            os.getenv("OLLAMA_URL", "http://localhost:11434"),
            os.getenv("OLLAMA_MODEL", "llama3.1:8b"),
            timeout=float(os.getenv("OLLAMA_TIMEOUT_SECONDS", "120")),
        )
        yield
        await app.state.ollama.close()

    app = FastAPI(title="DP 24x7 AI", version="0.1.0", lifespan=lifespan)

    def require_token(x_ai_token: str = Header(default="")) -> None:
        if token and not hmac.compare_digest(x_ai_token, token):
            raise HTTPException(status_code=401, detail="invalid X-AI-Token")

    async def complete(system: str, prompt: str) -> Insight:
        try:
            c = await app.state.ollama.chat(system, prompt)
        except OllamaError as e:
            log.warning("ollama failed: %s", e)
            raise HTTPException(status_code=502, detail=str(e)) from e
        return Insight(content=c.content, model=c.model, input_tokens=c.input_tokens, output_tokens=c.output_tokens, latency_ms=c.latency_ms)

    @app.get("/healthz")
    async def healthz():
        return {"status": "ok", "ollama": "up" if await app.state.ollama.ping() else "down", "model": app.state.ollama.model}

    @app.post("/v1/incident-summary", response_model=Insight, response_model_by_alias=True, dependencies=[Depends(require_token)])
    async def incident_summary(body: IncidentInput) -> Insight:
        return await complete(INCIDENT_SYSTEM, incident_prompt(body))

    @app.post("/v1/route-tips", response_model=Insight, response_model_by_alias=True, dependencies=[Depends(require_token)])
    async def route_tips(body: RouteInput) -> Insight:
        return await complete(ROUTE_SYSTEM, route_prompt(body))

    return app


app = create_app()
