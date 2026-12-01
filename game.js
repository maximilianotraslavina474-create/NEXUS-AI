(() => {
  const stage = document.querySelector("#gameStage");
  const canvas = document.querySelector("#gameCanvas");
  const ctx = canvas.getContext("2d");
  const overlay = document.querySelector("#gameOverlay");
  const overlayTitle = document.querySelector("#gameOverlayTitle");
  const overlayText = document.querySelector("#gameOverlayText");
  const startButton = document.querySelector("#gameStart");
  const pauseButton = document.querySelector("#gamePause");
  const scoreEl = document.querySelector("#gameScore");
  const bestEl = document.querySelector("#gameBest");
  const levelEl = document.querySelector("#gameLevel");
  const livesEl = document.querySelector("#gameLives");

  const BEST_KEY = "nexus-game-best";
  const MAX_LIVES = 3;
  const keys = new Set();

  let best = 0;
  try { best = Number(localStorage.getItem(BEST_KEY)) || 0; } catch {}

  let width = 0;
  let height = 0;
  let active = false;
  let state = "ready";
  let rafId = 0;
  let lastTime = 0;
  let pointerX = null;

  let player;
  let meteors = [];
  let orbs = [];
  let particles = [];
  let score = 0;
  let lives = MAX_LIVES;
  let level = 1;
  let elapsed = 0;
  let spawnTimer = 0;
  let orbTimer = 0;
  let invulnerable = 0;
  let shake = 0;

  const stars = Array.from({ length: 90 }, () => ({
    x: Math.random(),
    y: Math.random(),
    size: Math.random() * 1.6 + 0.3,
    speed: Math.random() * 0.08 + 0.02
  }));

  const rand = (min, max) => Math.random() * (max - min) + min;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function resetRound() {
    player = { x: width / 2, y: height - 52, r: 16, speed: 440 };
    meteors = [];
    orbs = [];
    particles = [];
    score = 0;
    lives = MAX_LIVES;
    level = 1;
    elapsed = 0;
    spawnTimer = 0.6;
    orbTimer = 2.5;
    invulnerable = 0;
    shake = 0;
    updateHud();
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!player) resetRound();
    player.y = height - 52;
    player.x = clamp(player.x, player.r, width - player.r);
    draw();
  }

  function spawnMeteor() {
    const r = rand(12, 30 + Math.min(level * 2, 14));
    const points = Array.from({ length: 9 }, (_, i) => ({
      angle: (i / 9) * Math.PI * 2,
      radius: r * rand(0.72, 1.08)
    }));
    meteors.push({
      x: rand(r, width - r),
      y: -r,
      r,
      vy: rand(140, 220) + level * 32,
      vx: rand(-30, 30),
      rotation: rand(0, Math.PI * 2),
      spin: rand(-2, 2),
      points
    });
  }

  function spawnOrb() {
    orbs.push({ x: rand(20, width - 20), y: -12, r: 9, vy: 120 + level * 14, phase: rand(0, 6) });
  }

  function burst(x, y, color, amount) {
    for (let i = 0; i < amount; i++) {
      const angle = rand(0, Math.PI * 2);
      const speed = rand(60, 280);
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: rand(0.35, 0.8),
        maxLife: 0.8,
        color,
        size: rand(1.5, 3.5)
      });
    }
  }

  function update(dt) {
    elapsed += dt;
    level = 1 + Math.floor(elapsed / 15);
    score += dt * 10 * level;

    const direction =
      (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) -
      (keys.has("ArrowLeft") || keys.has("KeyA") ? 1 : 0);
    if (direction) {
      player.x += direction * player.speed * dt;
    } else if (pointerX !== null) {
      player.x += (pointerX - player.x) * Math.min(1, dt * 14);
    }
    player.x = clamp(player.x, player.r, width - player.r);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnMeteor();
      spawnTimer = Math.max(0.2, 0.85 - level * 0.07) * rand(0.6, 1.3);
    }
    orbTimer -= dt;
    if (orbTimer <= 0) {
      spawnOrb();
      orbTimer = rand(2.8, 4.8);
    }

    for (const meteor of meteors) {
      meteor.y += meteor.vy * dt;
      meteor.x += meteor.vx * dt;
      meteor.rotation += meteor.spin * dt;
    }
    for (const orb of orbs) {
      orb.y += orb.vy * dt;
      orb.phase += dt * 5;
    }

    if (invulnerable > 0) invulnerable -= dt;

    meteors = meteors.filter(meteor => {
      const hit = Math.hypot(meteor.x - player.x, meteor.y - player.y) < meteor.r * 0.82 + player.r * 0.7;
      if (hit && invulnerable <= 0) {
        lives -= 1;
        invulnerable = 1.6;
        shake = 0.35;
        burst(meteor.x, meteor.y, "#ff8a6b", 26);
        return false;
      }
      return meteor.y - meteor.r < height;
    });

    orbs = orbs.filter(orb => {
      if (Math.hypot(orb.x - player.x, orb.y - player.y) < orb.r + player.r) {
        score += 50;
        burst(orb.x, orb.y, "#55d7e8", 18);
        return false;
      }
      return orb.y - orb.r < height;
    });

    for (const particle of particles) {
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vx *= 0.96;
      particle.vy *= 0.96;
      particle.life -= dt;
    }
    particles = particles.filter(particle => particle.life > 0);

    for (const star of stars) {
      star.y += star.speed * dt * (1 + level * 0.25);
      if (star.y > 1) { star.y -= 1; star.x = Math.random(); }
    }

    if (shake > 0) shake -= dt;
    updateHud();
    if (lives <= 0) gameOver();
  }

  function drawShip() {
    if (invulnerable > 0 && Math.floor(invulnerable * 12) % 2 === 0) return;
    const { x, y, r } = player;

    const flame = r * rand(0.7, 1.1);
    ctx.fillStyle = "#ffb36b";
    ctx.beginPath();
    ctx.moveTo(x - r * 0.35, y + r * 0.7);
    ctx.lineTo(x, y + r * 0.7 + flame);
    ctx.lineTo(x + r * 0.35, y + r * 0.7);
    ctx.fill();

    const gradient = ctx.createLinearGradient(x, y - r, x, y + r);
    gradient.addColorStop(0, "#55d7e8");
    gradient.addColorStop(1, "#8b7cff");
    ctx.shadowColor = "#8b7cff";
    ctx.shadowBlur = 18;
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.2);
    ctx.lineTo(x + r, y + r * 0.8);
    ctx.lineTo(x, y + r * 0.4);
    ctx.lineTo(x - r, y + r * 0.8);
    ctx.closePath();
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.fillStyle = "#edf2ff";
    ctx.beginPath();
    ctx.arc(x, y - r * 0.15, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  function draw() {
    if (!width) return;
    ctx.save();
    if (shake > 0) ctx.translate(rand(-5, 5), rand(-5, 5));

    ctx.fillStyle = "#070b16";
    ctx.fillRect(-10, -10, width + 20, height + 20);

    for (const star of stars) {
      ctx.globalAlpha = 0.35 + star.size * 0.3;
      ctx.fillStyle = "#c9d4f2";
      ctx.fillRect(star.x * width, star.y * height, star.size, star.size);
    }
    ctx.globalAlpha = 1;

    for (const orb of orbs) {
      const pulse = 1 + Math.sin(orb.phase) * 0.15;
      ctx.shadowColor = "#55d7e8";
      ctx.shadowBlur = 20;
      ctx.fillStyle = "#55d7e8";
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.r * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#e6fbff";
      ctx.beginPath();
      ctx.arc(orb.x, orb.y, orb.r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const meteor of meteors) {
      ctx.save();
      ctx.translate(meteor.x, meteor.y);
      ctx.rotate(meteor.rotation);
      ctx.fillStyle = "#3a4560";
      ctx.strokeStyle = "#ff8a6b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      meteor.points.forEach((point, i) => {
        const px = Math.cos(point.angle) * point.radius;
        const py = Math.sin(point.angle) * point.radius;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    if (player) drawShip();

    for (const particle of particles) {
      ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
      ctx.fillStyle = particle.color;
      ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function loop(time) {
    const dt = Math.min((time - lastTime) / 1000, 0.05);
    lastTime = time;
    update(dt);
    draw();
    if (state === "playing") rafId = requestAnimationFrame(loop);
  }

  function run() {
    cancelAnimationFrame(rafId);
    lastTime = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  function updateHud() {
    scoreEl.textContent = Math.floor(score).toLocaleString("es");
    bestEl.textContent = Math.floor(best).toLocaleString("es");
    levelEl.textContent = level;
    livesEl.textContent = `${Math.max(lives, 0)} / ${MAX_LIVES}`;
    pauseButton.textContent = state === "paused" ? "Continuar" : "Pausa";
    pauseButton.disabled = state !== "playing" && state !== "paused";
  }

  function showOverlay(title, text, buttonLabel) {
    overlayTitle.textContent = title;
    overlayText.textContent = text;
    startButton.textContent = buttonLabel;
    overlay.hidden = false;
    startButton.focus({ preventScroll: true });
  }

  function start() {
    resetRound();
    state = "playing";
    overlay.hidden = true;
    updateHud();
    run();
  }

  function pause() {
    if (state !== "playing") return;
    state = "paused";
    cancelAnimationFrame(rafId);
    updateHud();
    showOverlay("Pausa", "Tomate un respiro. Tu partida te espera.", "Continuar");
  }

  function resume() {
    if (state !== "paused") return;
    state = "playing";
    overlay.hidden = true;
    updateHud();
    run();
  }

  function gameOver() {
    state = "over";
    cancelAnimationFrame(rafId);
    const final = Math.floor(score);
    const isRecord = final > best;
    if (isRecord) {
      best = final;
      try { localStorage.setItem(BEST_KEY, String(best)); } catch {}
    }
    updateHud();
    showOverlay(
      isRecord ? "¡Nuevo récord!" : "Fin de la partida",
      `Hiciste ${final.toLocaleString("es")} puntos y llegaste al nivel ${level}.`,
      "Jugar de nuevo"
    );
  }

  function primaryAction() {
    if (state === "paused") resume();
    else if (state !== "playing") start();
  }

  startButton.addEventListener("click", primaryAction);
  pauseButton.addEventListener("click", () => (state === "paused" ? resume() : pause()));

  const isTyping = target => target instanceof HTMLElement && target.matches("input, textarea, [contenteditable]");

  window.addEventListener("keydown", event => {
    if (!active || isTyping(event.target)) return;
    if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD"].includes(event.code)) {
      keys.add(event.code);
      event.preventDefault();
    } else if (event.code === "Space" || event.code === "Enter") {
      if (event.target === startButton || event.target === pauseButton) return;
      if (state !== "playing") { event.preventDefault(); primaryAction(); }
    } else if (event.code === "KeyP" || event.code === "Escape") {
      state === "paused" ? resume() : pause();
    }
  });
  window.addEventListener("keyup", event => keys.delete(event.code));
  window.addEventListener("blur", () => { keys.clear(); pause(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) pause(); });

  const setPointer = event => {
    const rect = canvas.getBoundingClientRect();
    pointerX = event.clientX - rect.left;
  };
  canvas.addEventListener("pointerdown", setPointer);
  canvas.addEventListener("pointermove", setPointer);
  canvas.addEventListener("pointerleave", () => { pointerX = null; });

  new ResizeObserver(resize).observe(stage);

  window.nexusGame = {
    show() { active = true; resize(); },
    hide() { active = false; keys.clear(); pause(); }
  };

  updateHud();
})();
