"""Example FastAPI app instrumented with the DP 24x7 SDK.

Run:  DP_API_KEY=dp_live_... uvicorn app:app --port 8001
"""

import logging
import os
import random
import time

from fastapi import FastAPI
from sqlalchemy import create_engine, text

import dp24x7

dp24x7.init(
    service=os.getenv("DP_SERVICE", "example-fastapi"),
    environment=os.getenv("DP_ENVIRONMENT", "development"),
    release=os.getenv("DP_RELEASE", "0.1.0"),
)

log = logging.getLogger("example")
engine = create_engine("sqlite:///example.db")
dp24x7.instrument_sqlalchemy(engine)

with engine.begin() as conn:
    conn.execute(text("CREATE TABLE IF NOT EXISTS courses (id INTEGER PRIMARY KEY, title TEXT)"))
    conn.execute(text("INSERT OR IGNORE INTO courses VALUES (1, 'Algebra'), (2, 'Physics')"))

app = FastAPI(title="dp24x7 example")


@app.get("/")
def index():
    return {"ok": True}


@app.get("/slow")
def slow(ms: int = 750):
    time.sleep(ms / 1000)
    return {"slept_ms": ms}


@app.get("/boom")
def boom():
    dp24x7.set_user("student-42")
    raise RuntimeError("example failure from /boom")


@app.get("/courses/{course_id}")
def course(course_id: int):
    with engine.connect() as conn:
        row = conn.execute(text("SELECT id, title FROM courses WHERE id = :id"), {"id": course_id}).first()
    if row is None:
        log.warning("course %s not found", course_id)
        return {"error": "not found"}
    return {"id": row.id, "title": row.title}


@app.get("/llm")
def llm(prompt: str = "Explain photosynthesis in one line"):
    with dp24x7.llm_span("llama3.1:8b", system="ollama", operation="chat") as span:
        time.sleep(0.2)  # pretend to call Ollama
        answer = "Plants turn light, water and CO2 into sugar and oxygen."
        span.record_usage(input_tokens=len(prompt.split()) * 2, output_tokens=random.randint(20, 40))
    return {"answer": answer}


dp24x7.instrument_fastapi(app)
