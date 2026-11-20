# services/ai

A stateless FastAPI service that turns monitoring context into text using a local Ollama model.
Only the Go worker calls it, and it needs the `X-AI-Token` header.

| Endpoint                    | Input                                           | Output                                                       |
| --------------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| `POST /v1/incident-summary` | incident, timeline, errors seen during it       | Markdown: What happened / Impact / Likely cause / Next steps |
| `POST /v1/route-tips`       | route percentiles + slowest child spans and SQL | 3 numbered optimisation tips                                 |
| `GET /healthz`              |                                                 | `{"ollama": "up" \| "down", "model": ...}`                   |

How a result reaches the dashboard:

1. The API (on a user click) or the worker (when an incident resolves) inserts a `pending` row in `ai_insights`.
2. The worker gathers the context from Postgres and calls this service.
3. The service calls Ollama, and the worker stores the answer on the same row.
4. The dashboard polls until the row is completed.

## Local development

```sh
cd services/ai
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt   # macOS/Linux: .venv/bin/python
.venv/Scripts/python -m pytest -q                             # uses a fake Ollama, no model needed

docker compose --profile ai up -d ollama
docker compose exec ollama ollama pull qwen2.5:3b
bun run dev:ai                                                # serves on :8090
```

Then set these in `.env` and restart the API and worker:

```
AI_SERVICE_URL=http://localhost:8090
AI_SERVICE_TOKEN=dev-ai-token
```

## Configuration

| Env                      | Default                  |                                                  |
| ------------------------ | ------------------------ | ------------------------------------------------ |
| `OLLAMA_URL`             | `http://localhost:11434` |                                                  |
| `OLLAMA_MODEL`           | `llama3.1:8b`            | must be pulled; `qwen2.5:3b` fits an 8 GB server |
| `OLLAMA_TIMEOUT_SECONDS` | `120`                    | CPU-only inference is slow                       |
| `AI_SERVICE_TOKEN`       | empty (no auth)          | always set it outside local dev                  |
