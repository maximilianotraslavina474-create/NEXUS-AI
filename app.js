
const form = document.querySelector("#chatForm");
const promptInput = document.querySelector("#prompt");
const messagesEl = document.querySelector("#messages");
const sendButton = document.querySelector("#sendButton");
const connectionEl = document.querySelector("#connection");
const statusDot = document.querySelector("#statusDot");

const history = [];
let mode = "chat";
let activeView = "chat";

// MOTOR DE IA
let activeProvider = localStorage.getItem("nexus-provider") || "auto";

// Selector visual de motores
const providerBar = document.createElement("div");
providerBar.style.cssText = `
  display:flex;
  align-items:center;
  gap:10px;
  padding:10px;
  margin-bottom:10px;
  border:1px solid #ffffff25;
  border-radius:12px;
  background:#ffffff08;
  flex-wrap:wrap;
`;

const providerLabel = document.createElement("label");
providerLabel.textContent = "Motor de IA:";
providerLabel.style.fontWeight = "600";

const providerSelect = document.createElement("select");
providerSelect.id = "providerSelect";
providerSelect.style.cssText = `
  padding:9px;
  border-radius:8px;
  border:1px solid #ffffff35;
  background:#20283c;
  color:white;
  flex:1;
  min-width:150px;
`;

[
  ["auto", "Automático"],
  ["gemini", "Gemini"],
  ["openrouter", "OpenRouter"],
  ["ollama", "Ollama local"]
].forEach(([value, label]) => {
  const option = document.createElement("option");
  option.value = value;
  option.textContent = label;
  providerSelect.append(option);
});

providerSelect.value = activeProvider;

const providerHint = document.createElement("small");
providerHint.textContent = "Selección automática de proveedor";
providerHint.style.color = "#aeb8d0";

providerBar.append(providerLabel, providerSelect, providerHint);
form.parentElement.insertBefore(providerBar, form);

providerSelect.addEventListener("change", () => {
  activeProvider = providerSelect.value;
  localStorage.setItem("nexus-provider", activeProvider);

  const labels = {
    auto: "Selección automática de proveedor",
    gemini: "Motor Gemini seleccionado",
    openrouter: "Motor OpenRouter seleccionado",
    ollama: "Motor Ollama seleccionado"
  };

  providerHint.textContent = labels[activeProvider];
});

const starter = {
  html: `<!doctype html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mi primer proyecto</title>
</head>
<body>
  <main class="card">
    <div class="spark">✦</div>
    <h1>¡Hola, creador!</h1>
    <p>Este es tu primer proyecto en NEXUS AI.</p>
    <button id="action">Probar interacción</button>
    <p id="result" aria-live="polite"></p>
  </main>
</body>
</html>`,
  css: `* { box-sizing: border-box; }
body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, #10172b, #263b66);
  color: #f5f7ff;
  font-family: system-ui, sans-serif;
}
.card {
  width: min(90%, 420px);
  padding: 36px;
  text-align: center;
  border: 1px solid #ffffff30;
  border-radius: 22px;
  background: #ffffff12;
  box-shadow: 0 20px 60px #0004;
}
.spark { font-size: 34px; color: #9b8cff; }
button {
  padding: 11px 18px;
  border: 0;
  border-radius: 9px;
  background: #8877ff;
  color: white;
  cursor: pointer;
}`,
  js: `document.querySelector("#action").addEventListener("click", () => {
  document.querySelector("#result").textContent =
    "¡Funciona! Ya ejecutaste tu primer código.";
});`
};

const editor = document.querySelector("#codeEditor");
let project = { ...starter };
let activeEditor = "html";

function loadEditor(name) {
  activeEditor = name;
  editor.value = project[name];

  document.querySelectorAll(".tab").forEach(tab =>
    tab.classList.toggle("active", tab.dataset.editor === name)
  );

  document.querySelector("#editorLanguage").textContent = name.toUpperCase();
}

function saveProject() {
  project[activeEditor] = editor.value;

  try {
    localStorage.setItem("nexus-project", JSON.stringify(project));
    document.querySelector("#saveState").textContent = "Guardado local";
  } catch {
    document.querySelector("#saveState").textContent = "No se pudo guardar";
  }
}

function buildDocument() {
  const html = project.html;
  const style = `<style>\n${project.css}\n</style>`;
  const script = `<script>\n${project.js.replace(/<\/script/gi, "<\\/script")}\n<\/script>`;

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `${style}\n</head>`)
      .replace(/<\/body>/i, `${script}\n</body>`);
  }

  return `${html}\n${style}\n${script}`;
}

function runPreview() {
  project[activeEditor] = editor.value;
  document.querySelector("#preview").srcdoc = buildDocument();
  document.querySelector("#saveState").textContent = "Vista previa actualizada";
}

function switchView(view) {
  activeView = view;

  document.querySelector("#chatView").classList.toggle("active", view === "chat");
  document.querySelector("#labView").classList.toggle("active", view === "lab");

  document.querySelectorAll("[data-view]").forEach(button =>
    button.classList.toggle("active", button.dataset.view === view)
  );

  document.querySelector("#pageTitle").textContent =
    view === "chat" ? "Chat inteligente" : "Laboratorio de código";

  document.querySelector("#sidebar").classList.remove("open");

  if (view === "lab") runPreview();
}

async function checkStatus() {
  try {
    const response = await fetch("/api/status");
    const status = await response.json();

    connectionEl.textContent = status.configured
      ? "Servidor conectado"
      : "Revisar configuración de motores";

    statusDot.classList.toggle("online", status.configured);
  } catch {
    connectionEl.textContent = "Servidor desconectado";
    statusDot.classList.remove("online");
  }
}

function addMessage(role, text) {
  const welcome = messagesEl.querySelector(".welcome");
  if (welcome) welcome.remove();

  const row = document.createElement("div");
  row.className = `message ${role === "user" ? "user" : "assistant"}`;

  const avatar = document.createElement("div");
  avatar.className = "avatar";
  avatar.textContent = role === "user" ? "T" : "N";

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = text;

  row.append(avatar, bubble);
  messagesEl.append(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;

  return bubble;
}

async function sendMessage(text) {
  const clean = text.trim();

  if (!clean || sendButton.disabled) return;

  addMessage("user", clean);

  let prompt = clean;

  if (mode === "code") {
    prompt = `Respondé en modo programación: entregá código completo, explicá dónde colocarlo y cómo probarlo.\n\n${clean}`;
  }

  if (mode === "ideas") {
    prompt = `Actuá como diseñador de videojuegos. Ayudame a convertir esta idea en un plan técnico implementable.\n\n${clean}`;
  }

  history.push({ role: "user", text: prompt });

  promptInput.value = "";
  sendButton.disabled = true;
  sendButton.textContent = "Pensando…";

  const reply = addMessage("model", "NEXUS está preparando una respuesta…");

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: history,
        provider: activeProvider
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "No se pudo obtener una respuesta.");
    }

    reply.textContent = data.answer;

    if (data.provider) {
      reply.textContent += `\n\n— Motor: ${data.provider}`;
    }

    history.push({ role: "model", text: data.answer });

  } catch (error) {
    reply.textContent = `Error: ${error.message}`;
    history.pop();

  } finally {
    sendButton.disabled = false;
    sendButton.innerHTML = 'Enviar <span>↑</span>';
    promptInput.focus();
  }
}

form.addEventListener("submit", event => {
  event.preventDefault();
  sendMessage(promptInput.value);
});

document.querySelectorAll("[data-prompt]").forEach(button =>
  button.addEventListener("click", () => sendMessage(button.dataset.prompt))
);

document.querySelectorAll("[data-view]").forEach(button =>
  button.addEventListener("click", () => switchView(button.dataset.view))
);

document.querySelectorAll("[data-mode]").forEach(button => {
  button.addEventListener("click", () => {
    mode = button.dataset.mode;

    document.querySelectorAll("[data-mode]").forEach(item =>
      item.classList.toggle("active", item === button)
    );

    document.querySelector("#sidebar").classList.remove("open");
    switchView("chat");

    promptInput.placeholder =
      mode === "code"
        ? "Pegá tu código o describí qué querés programar…"
        : mode === "ideas"
        ? "Describí el videojuego que querés crear…"
        : "Escribí tu mensaje para NEXUS AI…";
  });
});

document.querySelector("#newChat").addEventListener("click", () => {
  history.length = 0;

  messagesEl.innerHTML = `
    <div class="welcome">
      <div class="orb">✦</div>
      <p class="eyebrow">NUEVA CONVERSACIÓN</p>
      <h2>¿Qué vamos a crear hoy?</h2>
      <p class="muted">Preguntame, compartí una idea o empecemos a programar.</p>
    </div>`;

  switchView("chat");
});

document.querySelector("#menuButton").addEventListener("click", () =>
  document.querySelector("#sidebar").classList.toggle("open")
);

document.querySelectorAll(".tab").forEach(tab =>
  tab.addEventListener("click", () => {
    saveProject();
    loadEditor(tab.dataset.editor);
  })
);

editor.addEventListener("input", () => {
  project[activeEditor] = editor.value;

  document.querySelector("#saveState").textContent = "Cambios sin guardar";

  clearTimeout(window.nexusSaveTimer);
  window.nexusSaveTimer = setTimeout(saveProject, 350);
});

document.querySelector("#runCode").addEventListener("click", () => {
  saveProject();
  runPreview();
});

document.querySelector("#resetCode").addEventListener("click", () => {
  if (!confirm("¿Restablecer los tres archivos al ejemplo inicial?")) return;

  project = { ...starter };
  localStorage.removeItem("nexus-project");

  loadEditor(activeEditor);
  runPreview();
});

document.querySelector("#downloadProject").addEventListener("click", () => {
  saveProject();

  const blob = new Blob([buildDocument()], {
    type: "text/html;charset=utf-8"
  });

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "mi-proyecto-nexus.html";
  link.click();

  URL.revokeObjectURL(url);
});

try {
  const saved = JSON.parse(localStorage.getItem("nexus-project") || "null");

  if (
    saved &&
    typeof saved.html === "string" &&
    typeof saved.css === "string" &&
    typeof saved.js === "string"
  ) {
    project = saved;
  }
} catch {}

loadEditor("html");
runPreview();
checkStatus();
    
