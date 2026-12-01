import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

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
        error: "Falta configurar GEMINI_API_KEY en el archivo .env. Consultá la guía INICIO.md."
      });
    }

    const messages = req.body?.messages;
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({ error: "No se recibió ningún mensaje." });
    }

    const contents = messages
      .filter(m => ["user", "model"].includes(m.role) && typeof m.text === "string")
      .slice(-20)
      .map(m => ({
        role: m.role,
        parts: [{ text: m.text.slice(0, 16000) }]
      }));

    if (!contents.length || contents.at(-1).role !== "user") {
      return res.status(400).json({ error: "El último mensaje debe ser del usuario." });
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
              "Sos un asistente especializado en programación, desarrollo de videojuegos, tecnología y aprendizaje.",
              "Cuando escribas código, entregá ejemplos completos, indicá en qué archivo colocarlos y explicá cómo probarlos.",
              "No afirmes que ejecutaste, probaste o verificaste código si no lo hiciste.",
              "Si el usuario pregunta por información actual y no tenés una herramienta de búsqueda conectada, aclaralo y no inventes fuentes.",
              "Priorizá soluciones seguras y explicaciones claras para principiantes."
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
        error: data?.error?.message || "El proveedor de IA rechazó la solicitud."
      });
    }

    const answer = data?.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("")
      .trim();

    if (!answer) {
      return res.status(502).json({ error: "La IA no devolvió una respuesta de texto." });
    }

    res.json({ answer });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "No se pudo conectar con el servicio de IA. Revisá tu conexión." });
  }
});

const port = Number(process.env.PORT) || 3000;
app.listen(port, "0.0.0.0", () => {
  console.log(`NEXUS AI listo en http://localhost:${port}`);
});