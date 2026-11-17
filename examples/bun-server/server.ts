import { instrumentHandler, log, withLLMSpan } from "@dp24x7/sdk/node";

// Map URLs to route templates so the Performance page groups /orders/1 and /orders/2 together.
const route = (req: Request) => {
  const { pathname } = new URL(req.url);
  return pathname.startsWith("/orders/") ? "/orders/:id" : pathname;
};

const server = Bun.serve({
  port: Number(process.env.PORT ?? 4002),
  fetch: instrumentHandler(
    async (req) => {
      const { pathname } = new URL(req.url);
      if (pathname === "/") return Response.json({ ok: true });
      if (pathname.startsWith("/orders/")) {
        await Bun.sleep(350);
        return Response.json({ id: pathname.split("/")[2] });
      }
      if (pathname === "/error") throw new RangeError("order total must be positive");
      if (pathname === "/llm") {
        const text = await withLLMSpan("qwen2.5:7b", async (llm) => {
          await Bun.sleep(80);
          llm.recordUsage(30, 90);
          return "summary";
        });
        return Response.json({ text });
      }
      log("warn", "route not found", { "url.path": pathname });
      return new Response("not found", { status: 404 });
    },
    { route },
  ),
  error: (err) => Response.json({ error: err.message }, { status: 500 }),
});

console.log(`example-bun-server on ${server.url}`);
