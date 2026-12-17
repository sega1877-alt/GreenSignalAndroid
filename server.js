import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const API_KEY = process.env.GAMEDATA365_API_KEY;

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/status", (_req, res) => {
  res.json({
    configured: Boolean(API_KEY),
    provider: "GameData365",
    table: "crazy_time",
    mode: "manual-sync"
  });
});

app.get("/api/history", async (req, res) => {
  if (!API_KEY) return res.status(503).json({ error: "API key is not configured on the server." });
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 50);
  try {
    const url = new URL("https://api.gamedata365.com/v1/gameshows/history");
    url.searchParams.set("table", "crazy_time");
    url.searchParams.set("limit", String(limit));
    const upstream = await fetch(url, {
      headers: { "X-API-Key": API_KEY },
      signal: AbortSignal.timeout(15000)
    });
    const data = await upstream.json();
    if (!upstream.ok) return res.status(upstream.status).json({ error: data.message || data.error || "Provider request failed", details: data });
    res.set("Cache-Control", "no-store");
    res.json({
      ...data,
      usage: {
        used: upstream.headers.get("X-Requests-Used"),
        limit: upstream.headers.get("X-Requests-Limit"),
        remaining: upstream.headers.get("X-Requests-Remaining"),
        reset: upstream.headers.get("X-Requests-Reset")
      }
    });
  } catch (e) {
    res.status(502).json({ error: "Could not reach GameData365", details: e.message });
  }
});

app.get("*", (_req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
app.listen(PORT, "0.0.0.0", () => console.log(`Crazy Time panel listening on ${PORT}`));
