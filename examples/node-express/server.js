import express from "express";
import pg from "pg";
import { captureException, log, setUser, withLLMSpan } from "@dp24x7/sdk/node";

const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://dp:dp_dev_password@localhost:5432/dp",
});
const app = express();

app.get("/", (_req, res) => res.json({ ok: true }));

app.get("/users/:id", async (req, res) => {
  setUser(req.params.id);
  const { rows } = await db.query("SELECT $1::int AS id, now() AS seen_at", [req.params.id]);
  res.json(rows[0]);
});

app.get("/slow", async (_req, res) => {
  await db.query("SELECT pg_sleep(0.6)");
  res.json({ slow: true });
});

app.get("/error", () => {
  // Express 5 forwards thrown errors to the error handler below.
  throw new TypeError("Cannot read properties of undefined (reading 'plan')");
});

app.get("/handled", (_req, res) => {
  try {
    JSON.parse("{not json");
  } catch (err) {
    captureException(err);
    log("warn", "could not parse webhook payload", { "webhook.source": "stripe" });
  }
  res.status(400).json({ handled: true });
});

app.get("/llm", async (_req, res) => {
  const answer = await withLLMSpan("llama3.1:8b", async (llm) => {
    await new Promise((r) => setTimeout(r, 120)); // stand-in for an Ollama call
    llm.recordUsage(57, 211);
    return "Paris";
  });
  res.json({ answer });
});

app.use((err, _req, res, _next) => {
  captureException(err);
  res.status(500).json({ error: err.message });
});

const port = Number(process.env.PORT ?? 4001);
app.listen(port, () => console.log(`example-node-express on http://localhost:${port}`));
