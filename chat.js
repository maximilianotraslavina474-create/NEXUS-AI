(() => {
  "use strict";

  const panel = document.getElementById("chat");
  const list = document.getElementById("chatList");
  const form = document.getElementById("chatForm");
  const input = document.getElementById("chatInput");
  const nameInput = document.getElementById("chatName");
  const toggle = document.getElementById("chatToggle");
  const status = document.getElementById("chatStatus");
  const badge = document.getElementById("chatBadge");

  const senderId = (() => {
    let id = sessionStorage.getItem("nexus-sender");
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      sessionStorage.setItem("nexus-sender", id);
    }
    return id;
  })();

  nameInput.value =
    localStorage.getItem("nexus-name") || `Jugador${Math.floor(1000 + Math.random() * 9000)}`;

  const seen = new Set();
  let unread = 0;

  const isOpen = () => !panel.classList.contains("collapsed");

  function setOpen(open) {
    panel.classList.toggle("collapsed", !open);
    toggle.setAttribute("aria-expanded", String(open));
    if (open) {
      unread = 0;
      badge.hidden = true;
      list.scrollTop = list.scrollHeight;
    }
  }

  function addMessage(msg) {
    if (seen.has(msg.id)) return;
    seen.add(msg.id);

    const row = document.createElement("div");
    row.className = "chat-msg" + (msg.sender === senderId ? " mine" : "");

    const who = document.createElement("b");
    who.textContent = msg.name;

    const body = document.createElement("span");
    body.textContent = msg.text;

    row.append(who, body);

    const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    list.appendChild(row);
    while (list.children.length > 80) list.firstChild.remove();
    if (stick) list.scrollTop = list.scrollHeight;

    if (!isOpen() && msg.sender !== senderId) {
      unread += 1;
      badge.textContent = unread > 9 ? "9+" : String(unread);
      badge.hidden = false;
    }
  }

  function connect() {
    const source = new EventSource("/api/room/stream");

    source.addEventListener("open", () => {
      status.textContent = "Conectando…";
    });
    source.addEventListener("history", (e) => {
      JSON.parse(e.data).forEach(addMessage);
    });
    source.addEventListener("message", (e) => addMessage(JSON.parse(e.data)));
    source.addEventListener("presence", (e) => {
      const { online } = JSON.parse(e.data);
      status.textContent = `${online} en línea`;
      status.dataset.state = "on";
    });
    source.addEventListener("error", () => {
      status.textContent = "Sin conexión";
      status.dataset.state = "off";
    });
  }

  async function send(text) {
    const name = nameInput.value.trim() || "Jugador";
    localStorage.setItem("nexus-name", name);
    try {
      const res = await fetch("/api/room/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, text, sender: senderId })
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showNotice(data.error || "No se pudo enviar el mensaje.");
      }
    } catch {
      showNotice("Sin conexión con el servidor.");
    }
  }

  function showNotice(text) {
    const row = document.createElement("div");
    row.className = "chat-msg notice";
    row.textContent = text;
    list.appendChild(row);
    list.scrollTop = list.scrollHeight;
    setTimeout(() => row.remove(), 3500);
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    send(text);
  });

  // Evita que las teclas del juego se activen mientras se escribe.
  for (const el of [input, nameInput]) {
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape" || (el === input && e.key === "Escape")) el.blur();
    });
    el.addEventListener("keyup", (e) => e.stopPropagation());
  }

  toggle.addEventListener("click", () => {
    setOpen(!isOpen());
    if (isOpen()) input.focus();
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Enter" && !e.isComposing && document.activeElement !== input) {
      e.preventDefault();
      setOpen(true);
      input.focus();
    }
  });

  setOpen(window.innerWidth > 720);
  connect();
})();
