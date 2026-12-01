
import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = express();
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(express.json({ limit: "1mb" }));

// Evitar publicar archivos internos del servidor
app.use((req, res, next) => {
  const blocked = [
    "/server.js",
    "/package.json",
    "/package-lock.json",
    "/README.md",
    "/INICIO.md",
    "/.env"
  ];

  if (blocked.includes(req.path)) {
    return res.sendStatus(404);
  }

  next();
});

app.use(express.static(__dirname, {
  dotfiles: "deny",
  index: "index.html"
}));

const SYSTEM_PROMPT = `
Tu nombre es NEXUS AI. Respondés en español salvo que te pidan otro idioma.
Sos un asistente especializado en programación, videojuegos, tecnología y aprendizaje.
Cuando escribas código, entregá ejemplos completos y explicá cómo probarlos.
No afirmes que ejecutaste código si no lo hiciste.
No inventes fuentes ni información.
Priorizá soluciones seguras y explicaciones claras.
`;

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

// Proveedores disponibles
function getProviders() {
  return {
    gemini: Boolean(process.env.GEMINI_API_KEY),
    openrouter: Boolean(process.env.OPENROUTER_API_KEY),
    ollama: Boolean(process.env.OLLAMA_BASE_URL)
  };
}

// Estado de conexión
app.get("/api/status", (_req, res) => {
  const providers = getProviders();

  res.json({
    ok: true,
    configured: Object.values(providers).some(Boolean),
    providers,
    model: DEFAULT_MODEL
  });
});

// Normalizar historial
function prepareMessages(messages) {
  return messages
    .filter(m =>
      ["user", "model"].includes(m.role) &&
      typeof m.text === "string"
    )
    .slice(-100)
    .map(m => ({
      role: m.role,
      text: m.text.slice(0, 16000)
    }));
}

// Motor Gemini
async function askGemini(messages) {
  const key = process.env.GEMINI_API_KEY;

  if (!key) throw new Error("Gemini no está configurado.");

  const model = DEFAULT_MODEL;

  const endpoint =
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

  const contents = messages.map(m => ({
    role: m.role,
    parts: [{ text: m.text }]
  }));

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: SYSTEM_PROMPT }]
      },
      contents,
      generationConfig: {
        temperature: 0.65,
        maxOutputTokens: 8192
      }
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error?.message || `Gemini respondió con error ${response.status}.`
    );
  }

  const answer = data?.candidates?.[0]?.content?.parts
    ?.map(part => part.text || "")
    .join("")
    .trim();

  if (!answer) throw new Error("Gemini no devolvió texto.");

  return answer;
}

// Motor OpenRouter
async function askOpenRouter(messages) {
  const key = process.env.OPENROUTER_API_KEY;
  const model = process.env.OPENROUTER_MODEL;

  if (!key) throw new Error("OpenRouter no está configurado.");
  if (!model) throw new Error("Falta configurar OPENROUTER_MODEL.");

  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://nexus-ai.vercel.app",
        "X-Title": "NEXUS AI"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          ...messages.map(m => ({
            role: m.role === "model" ? "assistant" : "user",
            content: m.text
          }))
        ],
        temperature: 0.65,
        max_tokens: 8192
      })
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error?.message || `OpenRouter respondió con error ${response.status}.`
    );
  }

  const answer = data?.choices?.[0]?.message?.content;

  if (!answer || typeof answer !== "string") {
    throw new Error("OpenRouter no devolvió texto.");
  }

  return answer.trim();
}

// Motor Ollama
async function askOllama(messages) {
  const base = process.env.OLLAMA_BASE_URL;
  const model = process.env.OLLAMA_MODEL;

  if (!base) throw new Error("Ollama no está configurado.");
  if (!model) throw new Error("Falta configurar OLLAMA_MODEL.");

  const endpoint = `${base.replace(/\/+$/, "")}/api/chat`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: false,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        ...messages.map(m => ({
          role: m.role === "model" ? "assistant" : "user",
          content: m.text
        }))
      ]
    })
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data?.error || `Ollama respondió con error ${response.status}.`
    );
  }

  const answer = data?.message?.content;

  if (!answer) throw new Error("Ollama no devolvió texto.");

  return answer.trim();
}

const engines = {
  gemini: askGemini,
  openrouter: askOpenRouter,
  ollama: askOllama
};

// Chat principal
app.post("/api/chat", async (req, res) => {
  const messages = req.body?.messages;
  const selected = req.body?.provider || "auto";

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({
      error: "No se recibió ningún mensaje."
    });
  }

  if (!["auto", "gemini", "openrouter", "ollama"].includes(selected)) {
    return res.status(400).json({
      error: "Motor de IA desconocido."
    });
  }

  const history = prepareMessages(messages);

  if (!history.length || history.at(-1).role !== "user") {
    return res.status(400).json({
      error: "El último mensaje debe ser del usuario."
    });
  }

  const configured = getProviders();

  const order = selected === "auto"
    ? ["gemini", "openrouter", "ollama"]
    : [selected];

  const errors = [];

  for (const name of order) {
    if (!configured[name]) {
      errors.push(`${name}: no está configurado.`);
      continue;
    }

    try {
      const answer = await engines[name](history);

      return res.json({
        answer,
        provider: name
      });

    } catch (error) {
      console.error(`${name} error:`, error.message);
      errors.push(`${name}: ${error.message}`);

      // En modo manual no se cambia de proveedor
      if (selected !== "auto") break;
    }
  }

  return res.status(503).json({
    code: "NO_ENGINE_AVAILABLE",
    error:
      "NEXUS AI no pudo obtener una respuesta. " +
      errors.join(" | ")
  });
});

// Vercel
export default app;

// Ejecución local
if (process.env.NODE_ENV !== "production") {
  const port = Number(process.env.PORT) || 3000;

  app.listen(port, "0.0.0.0", () => {
    console.log(`NEXUS AI listo en el puerto ${port}`);
  });
}
