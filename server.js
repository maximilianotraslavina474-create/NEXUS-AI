
import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.json({ limit: "1mb" }));

// Archivos de la aplicación web
app.use(express.static(__dirname, { dotfiles: "deny" }));

app.get("/api/status", (_req, res) => {
  res.json({
    ok: true,
    configured: Boolean(process.env.GEMINI_API_KEY),
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash"
  });
});

app.post("/api/chat", async (req, res) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(503).json({
        error: "Falta configurar GEMINI_API_KEY en Vercel."
      });
    }

    const messages = req.body?.messages;

    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: "No se recibió ningún mensaje."
      });
    }

    const contents = messages
      .filter(m => ["user", "model"].includes(m.role) && typeof m.text === "string")
      .slice(-20)
      .map(m => ({
        role: m.role,
        parts: [{ text: m.text.slice(0, 16000) }]
      }));

    if (!contents.length || contents.at(-1).role !== "user") {
      return res.status(400).json({
        error: "El último mensaje debe ser del usuario."
      });
    }

    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    const endpoint =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{
            text: [
              "Tu nombre es NEXUS AI. Respondés en español salvo que te pidan otro idioma.",
              "Sos un asistente especializado en programación, videojuegos, tecnología y aprendizaje.",
              "Cuando escribas código, entregá ejemplos completos y explicá cómo probarlos.",
              "No afirmes que ejecutaste código si no lo hiciste.",
              "No inventes fuentes ni información."
            ].join(" ")
          }]
        },
        contents,
        generationConfig: {
          temperature: 0.65,
          maxOutputTokens: 4096
        }
      })
    });

    const data = await upstream.json();

    if (!upstream.ok) {
      console.error("Gemini API error:", data);
      return res.status(upstream.status).json({
        error: data?.error?.message || "Error del proveedor de IA."
      });
    }

    const answer = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      return res.status(502).json({
        error: "La IA no devolvió una respuesta."
      });
    }

    res.json({ answer });

  } catch (error) {
    console.error(error);
    res.status(500).json({
      error: "No se pudo conectar con el servicio de IA."
    });
  }
});

// ---- Chat entre jugadores (tiempo real con Server-Sent Events) ----
const roomClients = new Set();
const roomHistory = [];
const ROOM_HISTORY_MAX = 50;
const sendLog = new Map();

function cleanText(value, max) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function roomBroadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of roomClients) client.write(payload);
}

app.get("/api/room/stream", (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  res.flushHeaders();
  res.write(`retry: 3000\n\n`);
  res.write(`event: history\ndata: ${JSON.stringify(roomHistory)}\n\n`);

  roomClients.add(res);
  roomBroadcast("presence", { online: roomClients.size });

  const heartbeat = setInterval(() => res.write(": ping\n\n"), 20000);
  req.on("close", () => {
    clearInterval(heartbeat);
    roomClients.delete(res);
    roomBroadcast("presence", { online: roomClients.size });
  });
});

app.post("/api/room/send", (req, res) => {
  const now = Date.now();
  const ip = req.ip || "anon";
  const recent = (sendLog.get(ip) || []).filter((t) => now - t < 10000);

  if (recent.length >= 8 || (recent.length && now - recent[recent.length - 1] < 600)) {
    return res.status(429).json({ error: "Vas muy rápido, espera un momento." });
  }

  const name = cleanText(req.body?.name, 16) || "Jugador";
  const text = cleanText(req.body?.text, 200);
  const sender = cleanText(req.body?.sender, 40);

  if (!text) {
    return res.status(400).json({ error: "El mensaje está vacío." });
  }

  recent.push(now);
  sendLog.set(ip, recent);

  const message = {
    id: `${now}-${Math.random().toString(36).slice(2, 8)}`,
    sender,
    name,
    text,
    time: now
  };

  roomHistory.push(message);
  if (roomHistory.length > ROOM_HISTORY_MAX) roomHistory.shift();
  roomBroadcast("message", message);

  res.json({ ok: true });
});

setInterval(() => {
  const now = Date.now();
  for (const [ip, times] of sendLog) {
    if (!times.some((t) => now - t < 10000)) sendLog.delete(ip);
  }
}, 60000).unref();

// Vercel utiliza esta exportación
export default app;

// Ejecución local
if (process.env.NODE_ENV !== "production") {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`NEXUS AI listo en el puerto ${port}`);
  });
      }
