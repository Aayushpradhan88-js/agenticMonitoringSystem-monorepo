# DP 24x7 — FastAPI example

A small FastAPI app wired up with the `dp24x7` SDK. Each route exercises one feature:

| Route               | Shows up in DP 24x7 as                                                                |
| ------------------- | ------------------------------------------------------------------------------------- |
| `GET /`             | a normal server span (`http.route = /`)                                               |
| `GET /slow?ms=750`  | a slow endpoint (sleeps)                                                              |
| `GET /boom`         | an unhandled `RuntimeError` → error group, with `enduser.id = student-42`             |
| `GET /courses/{id}` | a server span with a child SQLite DB span (SQLAlchemy); `/courses/999` logs a WARNING |
| `GET /llm`          | a GenAI span (`gen_ai.system=ollama`, model, token usage)                             |

## Run

```bash
cd examples/python-fastapi
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt        # .venv/bin/pip on Linux/macOS

export DP_API_KEY=dp_live_...                         # PowerShell: $env:DP_API_KEY="dp_live_..."
export DP_ENDPOINT=http://localhost:8080              # default
.venv/Scripts/uvicorn app:app --port 8001

# in another shell
.venv/Scripts/python smoke.py                         # hits every route once
```

Spans are batched (exported every ~5 s) and flushed on shutdown, so stop uvicorn with Ctrl+C
or wait a few seconds before looking in the dashboard. The service name defaults to
`example-fastapi` (override with `DP_SERVICE`).
