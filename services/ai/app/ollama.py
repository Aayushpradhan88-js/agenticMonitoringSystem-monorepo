"""Minimal Ollama chat client (non-streaming)."""

import time
from dataclasses import dataclass

import httpx


class OllamaError(Exception):
    pass


@dataclass
class Completion:
    content: str
    model: str
    input_tokens: int | None
    output_tokens: int | None
    latency_ms: int


class Ollama:
    def __init__(self, base_url: str, model: str, timeout: float = 120.0, transport: httpx.AsyncBaseTransport | None = None):
        self.model = model
        self._client = httpx.AsyncClient(base_url=base_url.rstrip("/"), timeout=timeout, transport=transport)

    async def chat(self, system: str, user: str, temperature: float = 0.2) -> Completion:
        start = time.monotonic()
        try:
            res = await self._client.post(
                "/api/chat",
                json={
                    "model": self.model,
                    "stream": False,
                    "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
                    "options": {"temperature": temperature},
                },
            )
        except httpx.HTTPError as e:
            raise OllamaError(f"cannot reach Ollama: {e}") from e
        if res.status_code == 404:
            raise OllamaError(f"model {self.model!r} is not pulled; run `ollama pull {self.model}`")
        if res.status_code >= 400:
            raise OllamaError(f"Ollama returned {res.status_code}: {res.text[:300]}")
        body = res.json()
        content = (body.get("message") or {}).get("content", "").strip()
        if not content:
            raise OllamaError("Ollama returned an empty answer")
        return Completion(
            content=content,
            model=body.get("model", self.model),
            input_tokens=body.get("prompt_eval_count"),
            output_tokens=body.get("eval_count"),
            latency_ms=int((time.monotonic() - start) * 1000),
        )

    async def ping(self) -> bool:
        try:
            return (await self._client.get("/api/tags", timeout=3)).status_code == 200
        except httpx.HTTPError:
            return False

    async def close(self) -> None:
        await self._client.aclose()
