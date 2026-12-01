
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
      .slice(-100)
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
          maxOutputTokens: 8192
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

// Vercel utiliza esta exportación
export default app;

// Ejecución local
if (process.env.NODE_ENV !== "production") {
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, "0.0.0.0", () => {
    console.log(`NEXUS AI listo en el puerto ${port}`);
  });
      }
