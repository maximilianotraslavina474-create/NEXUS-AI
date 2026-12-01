(() => {
  "use strict";

  const WORLD = 3000;
  const TILE = 64;
  const DAY_LEN = 150;
  const TAU = Math.PI * 2;

  const $ = (id) => document.getElementById(id);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const rint = (a, b) => Math.floor(rnd(a, b + 1));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  const canvas = $("game");
  const ctx = canvas.getContext("2d");
  const dark = document.createElement("canvas");
  const dctx = dark.getContext("2d");
  let W = 0;
  let H = 0;
  let dpr = 1;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    for (const c of [canvas, dark]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
  }
  window.addEventListener("resize", resize);
  resize();

  const ITEMS = {
    wood: { name: "Madera", color: "#a8703a" },
    stone: { name: "Piedra", color: "#9aa0a6" },
    berries: { name: "Bayas", color: "#c2395a" },
    meat: { name: "Carne", color: "#d9726b" },
    cooked: { name: "Asada", color: "#c98a3c" },
    pelt: { name: "Piel", color: "#8b6b4a" }
  };

  const RECIPES = [
    { id: "axe", name: "Hacha", cost: { wood: 5, stone: 3 }, once: true, tip: "Doble recolección" },
    { id: "sword", name: "Espada", cost: { wood: 4, stone: 6 }, once: true, tip: "Mucho más daño" },
    { id: "armor", name: "Armadura", cost: { pelt: 4 }, once: true, tip: "-40% de daño" },
    { id: "fire", name: "Fogata", cost: { wood: 6, stone: 2 }, tip: "Luz y protección" },
    { id: "cook", name: "Cocinar", cost: { meat: 1 }, tip: "Junto a una fogata" }
  ];

  const PROMPTS = { tree: "E · Talar", rock: "E · Picar", bush: "E · Recoger bayas", water: "E · Beber" };

  let S = null;
  let running = false;
  let last = 0;
  let uiTimer = 0;

  const keys = {};
  const touch = { x: 0, y: 0, use: false, run: false };
  let mouse = { x: 0, y: 0 };

  // ---------- Mundo ----------
  function newGame() {
    S = {
      t: 0,
      clock: 0.03,
      day: 1,
      kills: 0,
      over: false,
      spawnT: 2,
      shake: 0,
      p: {
        x: WORLD / 2, y: WORLD / 2, hp: 100, maxHp: 100, hunger: 100, thirst: 100, stamina: 100,
        face: 0, atk: 0, atkCd: 0, useCd: 0, hurt: 0, level: 1, xp: 0, step: 0, tired: false, staminaWait: 0
      },
      inv: { wood: 0, stone: 0, berries: 0, meat: 0, cooked: 0, pelt: 0 },
      gear: { axe: false, sword: false, armor: false },
      nodes: [],
      wolves: [],
      fires: [],
      floats: []
    };
    generateWorld();
    for (let i = 0; i < 3; i++) spawnWolf(900, 1200);
    $("log").innerHTML = "";
    renderUI(true);
  }

  function generateWorld() {
    const nodes = S.nodes;
    const cx = WORLD / 2;
    const cy = WORLD / 2;

    function place(type, count, r, hp, opts = {}) {
      let placed = 0;
      let tries = 0;
      while (placed < count && tries < count * 40) {
        tries++;
        let x;
        let y;
        if (opts.ann) {
          const a = rnd(0, TAU);
          const d = rnd(opts.ann[0], opts.ann[1]);
          x = cx + Math.cos(a) * d;
          y = cy + Math.sin(a) * d;
        } else {
          x = rnd(60, WORLD - 60);
          y = rnd(60, WORLD - 60);
          if (Math.hypot(x - cx, y - cy) < 150) continue;
        }
        const rr = typeof r === "function" ? r() : r;
        if (nodes.some((n) => Math.hypot(n.x - x, n.y - y) < n.r + rr + 24)) continue;
        nodes.push({ type, x, y, r: rr, hp, max: hp, regrow: 0, shake: 0, seed: Math.random() });
        placed++;
      }
    }

    place("water", 1, 70, 1, { ann: [300, 380] });
    place("tree", 8, 14, 4, { ann: [170, 420] });
    place("rock", 5, 17, 5, { ann: [200, 440] });
    place("bush", 4, 14, 1, { ann: [220, 420] });
    place("water", 7, () => rnd(55, 95), 1);
    place("tree", 190, 14, 4);
    place("rock", 80, 17, 5);
    place("bush", 55, 14, 1);
  }

  // ---------- Tiempo ----------
  function darkness(c) {
    if (c < 0.55) return 0;
    if (c < 0.7) return ((c - 0.55) / 0.15) * 0.82;
    if (c < 0.92) return 0.82;
    return (1 - (c - 0.92) / 0.08) * 0.82;
  }
  const isNight = () => darkness(S.clock) > 0.4;
  function phaseName(c) {
    if (c < 0.1) return "Amanecer";
    if (c < 0.55) return "Día";
    if (c < 0.7) return "Atardecer";
    if (c < 0.92) return "Noche";
    return "Madrugada";
  }

  // ---------- Utilidades de juego ----------
  function nearFire(x, y, r) {
    for (const f of S.fires) if (Math.hypot(f.x - x, f.y - y) < r) return f;
    return null;
  }

  function nearestNode(range) {
    const p = S.p;
    let best = null;
    let bd = range;
    for (const n of S.nodes) {
      if (n.regrow > 0) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y) - n.r;
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  function say(text, type = "") {
    const el = document.createElement("div");
    el.className = "msg " + type;
    el.textContent = text;
    const box = $("log");
    box.appendChild(el);
    while (box.children.length > 4) box.firstChild.remove();
    setTimeout(() => el.classList.add("out"), 3200);
    setTimeout(() => el.remove(), 3800);
  }

  function floatText(x, y, text, color) {
    S.floats.push({ x, y, text, color, life: 0.9 });
  }

  function give(item, n) {
    S.inv[item] += n;
    floatText(S.p.x, S.p.y - 24, "+" + n + " " + ITEMS[item].name, "#f0e3b8");
  }

  function addXp(n) {
    const p = S.p;
    p.xp += n;
    let need = 30 + p.level * 25;
    while (p.xp >= need) {
      p.xp -= need;
      p.level++;
      p.maxHp += 10;
      p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.3);
      say("¡Subiste al nivel " + p.level + "! Más vida y más daño.", "lvl");
      floatText(p.x, p.y - 40, "NIVEL " + p.level, "#c9a6ff");
      need = 30 + p.level * 25;
    }
  }

  function hurtPlayer(dmg) {
    const p = S.p;
    const real = dmg * (S.gear.armor ? 0.6 : 1);
    p.hp -= real;
    p.hurt = 0.3;
    S.shake = 6;
    floatText(p.x, p.y - 20, "-" + Math.round(real), "#ff7a72");
    const h = $("hurt");
    h.classList.add("on");
    setTimeout(() => h.classList.remove("on"), 90);
    if (p.hp <= 0) gameOver();
  }

  // ---------- Acciones ----------
  function interact() {
    const p = S.p;
    if (p.useCd > 0 || S.over) return;
    const n = nearestNode(38);
    if (!n) return;
    p.useCd = 0.4;
    p.face = Math.atan2(n.y - p.y, n.x - p.x);
    n.shake = 0.2;
    const mult = S.gear.axe ? 2 : 1;

    if (n.type === "tree") {
      give("wood", mult);
      if (--n.hp <= 0) { n.regrow = 90; addXp(3); }
    } else if (n.type === "rock") {
      give("stone", mult);
      if (--n.hp <= 0) { n.regrow = 110; addXp(3); }
    } else if (n.type === "bush") {
      give("berries", rint(2, 3));
      n.regrow = 45;
      addXp(1);
    } else if (n.type === "water") {
      p.thirst = Math.min(100, p.thirst + 22);
      floatText(p.x, p.y - 24, "Bebes agua", "#8fd0ff");
    }
    renderUI(true);
  }

  function attack(angle) {
    const p = S.p;
    if (p.atkCd > 0 || S.over) return;
    if (typeof angle === "number") p.face = angle;
    p.atkCd = 0.45;
    p.atk = 0.2;
    const dmg = 10 + (S.gear.sword ? 14 : 0) + (p.level - 1) * 2;
    const reach = S.gear.sword ? 70 : 54;
    const fx = Math.cos(p.face);
    const fy = Math.sin(p.face);

    for (const w of S.wolves) {
      const dx = w.x - p.x;
      const dy = w.y - p.y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > reach + 12) continue;
      if (d > 26 && (dx / d) * fx + (dy / d) * fy < 0.15) continue;
      w.hp -= dmg;
      w.hit = 0.15;
      w.kx = (dx / d) * 260;
      w.ky = (dy / d) * 260;
      floatText(w.x, w.y - 22, String(Math.round(dmg)), "#ffe28a");
      if (w.hp <= 0) killWolf(w);
    }
    S.wolves = S.wolves.filter((w) => w.hp > 0);
  }

  function killWolf(w) {
    S.kills++;
    const meat = w.alpha ? rint(2, 3) : rint(1, 2);
    S.inv.meat += meat;
    floatText(w.x, w.y - 30, "+" + meat + " Carne", "#f0e3b8");
    if (w.alpha || Math.random() < 0.6) {
      S.inv.pelt++;
      floatText(w.x, w.y - 46, "+1 Piel", "#f0e3b8");
    }
    addXp(w.alpha ? 50 : 15);
    renderUI(true);
  }

  function eat() {
    const p = S.p;
    const inv = S.inv;
    if (S.over) return;
    if (inv.cooked > 0) {
      inv.cooked--;
      p.hunger = Math.min(100, p.hunger + 45);
      p.hp = Math.min(p.maxHp, p.hp + 8);
      floatText(p.x, p.y - 24, "Delicioso", "#9be27a");
    } else if (inv.berries > 0) {
      inv.berries--;
      p.hunger = Math.min(100, p.hunger + 14);
      p.thirst = Math.min(100, p.thirst + 4);
      floatText(p.x, p.y - 24, "Bayas", "#9be27a");
    } else if (inv.meat > 0) {
      inv.meat--;
      p.hunger = Math.min(100, p.hunger + 20);
      p.hp -= 6;
      say("La carne cruda te cae mal. Cocínala en una fogata.", "bad");
      if (p.hp <= 0) gameOver();
    } else {
      say("No tienes comida.", "bad");
      return;
    }
    renderUI(true);
  }

  function canCraft(r) {
    if (r.once && S.gear[r.id]) return false;
    for (const k in r.cost) if (S.inv[k] < r.cost[k]) return false;
    if (r.id === "cook" && !nearFire(S.p.x, S.p.y, 120)) return false;
    if (r.id === "fire" && S.fires.length >= 6) return false;
    return true;
  }

  function craft(id) {
    if (S.over) return;
    const r = RECIPES.find((x) => x.id === id);
    if (!r) return;
    if (!canCraft(r)) {
      if (r.id === "cook" && S.inv.meat > 0) say("Acércate a una fogata para cocinar.", "bad");
      else if (r.once && S.gear[r.id]) say("Ya tienes: " + r.name + ".");
      else say("Te faltan materiales para: " + r.name + ".", "bad");
      return;
    }
    for (const k in r.cost) S.inv[k] -= r.cost[k];
    const p = S.p;
    if (r.once) {
      S.gear[r.id] = true;
      say("Fabricaste: " + r.name + ". " + r.tip + ".", "good");
    } else if (r.id === "fire") {
      S.fires.push({ x: p.x + Math.cos(p.face) * 44, y: p.y + Math.sin(p.face) * 44, life: 150, max: 150 });
      say("Encendiste una fogata. Los lobos la evitan.", "good");
    } else if (r.id === "cook") {
      S.inv.cooked++;
      floatText(p.x, p.y - 24, "+1 Asada", "#f0e3b8");
    }
    renderUI(true);
  }

  // ---------- Lobos ----------
  function spawnWolf(dMin = 520, dMax = 720) {
    const p = S.p;
    for (let i = 0; i < 8; i++) {
      const a = rnd(0, TAU);
      const d = rnd(dMin, dMax);
      const x = clamp(p.x + Math.cos(a) * d, 40, WORLD - 40);
      const y = clamp(p.y + Math.sin(a) * d, 40, WORLD - 40);
      if (nearFire(x, y, 220)) continue;
      const alpha = S.day >= 3 && Math.random() < 0.2 + Math.min(S.day * 0.03, 0.25);
      S.wolves.push({
        x, y, alpha, hp: alpha ? 90 : 34, max: alpha ? 90 : 34,
        speed: alpha ? 108 : 92, dmg: alpha ? 15 : 8,
        cd: 0, face: 0, kx: 0, ky: 0, wt: 0, wdx: 0, wdy: 0, hit: 0
      });
      return;
    }
  }

  function updateWolves(dt) {
    const p = S.p;
    const night = isNight();
    const target = night ? Math.min(5 + S.day, 14) : Math.min(2 + Math.floor(S.day / 2), 6);
    S.spawnT -= dt;
    if (S.spawnT <= 0) {
      S.spawnT = night ? 2 : 4;
      if (S.wolves.length < target) spawnWolf();
    }

    for (const w of S.wolves) {
      w.hit -= dt;
      w.cd -= dt;
      w.x += w.kx * dt;
      w.y += w.ky * dt;
      const decay = Math.pow(0.002, dt);
      w.kx *= decay;
      w.ky *= decay;

      const dx = p.x - w.x;
      const dy = p.y - w.y;
      const d = Math.hypot(dx, dy) || 1;
      const fire = nearFire(w.x, w.y, 150);
      const aggro = (w.alpha ? 320 : 240) + (night ? 80 : 0);
      let mx = 0;
      let my = 0;
      let sp = w.speed * (night ? 1.15 : 1);

      if (fire) {
        const fx = w.x - fire.x;
        const fy = w.y - fire.y;
        const fd = Math.hypot(fx, fy) || 1;
        mx = fx / fd;
        my = fy / fd;
      } else if (d < aggro) {
        if (d > 26) {
          mx = dx / d;
          my = dy / d;
        } else if (w.cd <= 0) {
          w.cd = 1.1;
          hurtPlayer(w.dmg);
        }
        w.face = Math.atan2(dy, dx);
      } else {
        w.wt -= dt;
        if (w.wt <= 0) {
          w.wt = rnd(1.5, 4);
          if (Math.random() < 0.35) { w.wdx = 0; w.wdy = 0; }
          else { const a = rnd(0, TAU); w.wdx = Math.cos(a); w.wdy = Math.sin(a); }
        }
        mx = w.wdx;
        my = w.wdy;
        sp *= 0.35;
      }

      if (mx || my) {
        w.x += mx * sp * dt;
        w.y += my * sp * dt;
        if (!(d < aggro && !fire)) w.face = Math.atan2(my, mx);
      }
      w.x = clamp(w.x, 20, WORLD - 20);
      w.y = clamp(w.y, 20, WORLD - 20);
    }
    S.wolves = S.wolves.filter((w) => Math.hypot(w.x - p.x, w.y - p.y) < 1400);
  }

  // ---------- Actualización ----------
  function update(dt) {
    const p = S.p;
    S.t += dt;

    S.clock += dt / DAY_LEN;
    if (S.clock >= 1) {
      S.clock -= 1;
      S.day++;
      say("Amanece el día " + S.day + ". Sigues con vida.", "good");
    }

    // Movimiento
    let ix = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0) + touch.x;
    let iy = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0) + touch.y;
    const len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    const moving = len > 0.05;

    const wantRun = (keys.ShiftLeft || keys.ShiftRight || touch.run) && moving;
    let speed = 125;
    if (wantRun && p.stamina > 0 && !p.tired) {
      speed = 200;
      p.stamina = Math.max(0, p.stamina - 26 * dt);
      p.staminaWait = 0.8;
      if (p.stamina <= 0) p.tired = true;
    } else {
      p.staminaWait -= dt;
      if (p.staminaWait <= 0) p.stamina = Math.min(100, p.stamina + 20 * dt);
      if (p.tired && p.stamina > 25) p.tired = false;
    }

    for (const n of S.nodes) {
      if (n.type === "water" && Math.hypot(n.x - p.x, n.y - p.y) < n.r) { speed *= 0.55; break; }
    }

    if (moving) {
      p.x += ix * speed * dt;
      p.y += iy * speed * dt;
      p.face = Math.atan2(iy, ix);
      p.step += dt * speed * 0.06;
    }
    p.x = clamp(p.x, 14, WORLD - 14);
    p.y = clamp(p.y, 14, WORLD - 14);

    // Colisiones con árboles y rocas
    for (const n of S.nodes) {
      if (n.type === "water" || n.type === "bush") continue;
      const dx = p.x - n.x;
      const dy = p.y - n.y;
      if (Math.abs(dx) > 40 || Math.abs(dy) > 40) continue;
      const rr = (n.regrow > 0 ? 6 : n.r) + 9;
      const d = Math.hypot(dx, dy);
      if (d < rr && d > 0.001) {
        p.x = n.x + (dx / d) * rr;
        p.y = n.y + (dy / d) * rr;
      }
    }

    // Temporizadores
    p.atkCd -= dt;
    p.atk -= dt;
    p.useCd -= dt;
    p.hurt -= dt;
    S.shake = Math.max(0, S.shake - dt * 30);

    if (keys.KeyE || touch.use) interact();
    if (keys.Space) attack();

    for (const n of S.nodes) {
      n.shake -= dt;
      if (n.regrow > 0) {
        n.regrow -= dt;
        if (n.regrow <= 0) n.hp = n.max;
      }
    }

    for (const f of S.fires) f.life -= dt;
    const before = S.fires.length;
    S.fires = S.fires.filter((f) => f.life > 0);
    if (S.fires.length < before) say("Una fogata se apagó.", "bad");

    // Supervivencia
    p.hunger = Math.max(0, p.hunger - 0.33 * dt);
    p.thirst = Math.max(0, p.thirst - 0.45 * dt);
    const fire = nearFire(p.x, p.y, 130);
    if (p.hunger <= 0 || p.thirst <= 0) {
      p.hp -= 2 * dt;
      if (p.hp <= 0) gameOver(p.thirst <= 0 ? "Moriste de sed." : "Moriste de hambre.");
    } else if (p.hunger > 40 && p.thirst > 40) {
      p.hp = Math.min(p.maxHp, p.hp + (fire ? 2.2 : 0.5) * dt);
    }

    updateWolves(dt);

    for (const f of S.floats) { f.life -= dt; f.y -= 28 * dt; }
    S.floats = S.floats.filter((f) => f.life > 0);

    uiTimer -= dt;
    if (uiTimer <= 0) { uiTimer = 0.12; renderUI(false); }
  }

  function gameOver(reason) {
    if (S.over) return;
    S.over = true;
    running = false;
    const p = S.p;
    showOverlay({
      title: "Has caído",
      text: reason || "Los lobos acabaron contigo. Las Tierras Salvajes no perdonan.",
      stats: [["Días", S.day], ["Nivel", p.level], ["Lobos", S.kills]],
      button: "Intentar de nuevo"
    });
  }

  // ---------- Dibujo ----------
  function hash(x, y) {
    return (((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000 / 1000;
  }

  const GROUND = ["#3e6b3a", "#3a6636", "#41703d", "#396233"];

  function render() {
    const p = S.p;
    const sh = S.shake;
    const camx = p.x - W / 2 + (sh ? rnd(-sh, sh) * 0.3 : 0);
    const camy = p.y - H / 2 + (sh ? rnd(-sh, sh) * 0.3 : 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#14110f";
    ctx.fillRect(0, 0, W, H);

    const tx0 = Math.floor(camx / TILE);
    const ty0 = Math.floor(camy / TILE);
    const tx1 = Math.floor((camx + W) / TILE);
    const ty1 = Math.floor((camy + H) / TILE);
    const maxT = WORLD / TILE;
    for (let ty = ty0; ty <= ty1; ty++) {
      for (let tx = tx0; tx <= tx1; tx++) {
        if (tx < 0 || ty < 0 || tx >= maxT || ty >= maxT) continue;
        const h = hash(tx, ty);
        const sx = tx * TILE - camx;
        const sy = ty * TILE - camy;
        ctx.fillStyle = GROUND[Math.floor(h * 4)];
        ctx.fillRect(sx, sy, TILE + 1, TILE + 1);
        if (h > 0.6) {
          ctx.strokeStyle = "rgba(20,50,20,0.45)";
          ctx.lineWidth = 1.5;
          const gx = sx + h * 40 + 8;
          const gy = sy + ((h * 977) % 1) * 40 + 12;
          ctx.beginPath();
          ctx.moveTo(gx, gy); ctx.lineTo(gx - 2, gy - 6);
          ctx.moveTo(gx + 3, gy); ctx.lineTo(gx + 4, gy - 7);
          ctx.stroke();
        }
      }
    }

    // Lagos
    for (const n of S.nodes) {
      if (n.type !== "water") continue;
      const sx = n.x - camx;
      const sy = n.y - camy;
      if (sx < -n.r - 20 || sy < -n.r - 20 || sx > W + n.r + 20 || sy > H + n.r + 20) continue;
      ctx.fillStyle = "#2c5c72";
      ctx.beginPath(); ctx.ellipse(sx, sy, n.r + 6, n.r * 0.82 + 6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "#3a82ad";
      ctx.beginPath(); ctx.ellipse(sx, sy, n.r, n.r * 0.82, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1.5;
      const rip = (S.t * 12 + n.seed * 50) % 40;
      ctx.beginPath(); ctx.ellipse(sx - n.r * 0.2, sy, rip, rip * 0.5, 0, 0, TAU); ctx.stroke();
    }

    // Base de fogatas
    for (const f of S.fires) drawFire(f, camx, camy);

    // Objetos ordenados por profundidad
    const items = [];
    for (const n of S.nodes) {
      if (n.type === "water") continue;
      const sx = n.x - camx;
      const sy = n.y - camy;
      if (sx < -60 || sy < -80 || sx > W + 60 || sy > H + 60) continue;
      items.push({ y: n.y, kind: "n", o: n });
    }
    for (const w of S.wolves) {
      const sx = w.x - camx;
      const sy = w.y - camy;
      if (sx < -60 || sy < -60 || sx > W + 60 || sy > H + 60) continue;
      items.push({ y: w.y, kind: "w", o: w });
    }
    items.push({ y: p.y, kind: "p", o: p });
    items.sort((a, b) => a.y - b.y);
    for (const it of items) {
      if (it.kind === "n") drawNode(it.o, camx, camy);
      else if (it.kind === "w") drawWolf(it.o, camx, camy);
      else drawPlayer(camx, camy);
    }

    // Indicador de interacción
    if (!S.over) {
      const n = nearestNode(38);
      if (n) {
        const txt = PROMPTS[n.type];
        ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif";
        const tw = ctx.measureText(txt).width + 16;
        const bx = n.x - camx - tw / 2;
        const by = n.y - camy - n.r - (n.type === "tree" ? 54 : 30);
        ctx.fillStyle = "rgba(20,15,10,0.85)";
        ctx.beginPath(); ctx.roundRect(bx, by, tw, 22, 6); ctx.fill();
        ctx.fillStyle = "#f2a93b";
        ctx.textAlign = "center";
        ctx.fillText(txt, bx + tw / 2, by + 15);
      }
    }

    // Textos flotantes
    ctx.textAlign = "center";
    ctx.font = "700 13px ui-sans-serif, system-ui, sans-serif";
    for (const f of S.floats) {
      ctx.globalAlpha = Math.min(1, f.life * 1.6);
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillText(f.text, f.x - camx + 1, f.y - camy + 1);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x - camx, f.y - camy);
    }
    ctx.globalAlpha = 1;

    drawDarkness(camx, camy);
    drawMinimap();
  }

  function drawFire(f, camx, camy) {
    const sx = f.x - camx;
    const sy = f.y - camy;
    if (sx < -60 || sy < -60 || sx > W + 60 || sy > H + 60) return;
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath(); ctx.ellipse(sx, sy + 6, 18, 8, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = "#5a3a1e";
    ctx.lineWidth = 6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(sx - 14, sy + 6); ctx.lineTo(sx + 14, sy - 2);
    ctx.moveTo(sx - 14, sy - 2); ctx.lineTo(sx + 14, sy + 6);
    ctx.stroke();
    const fl = 1 + Math.sin(S.t * 14 + f.x) * 0.15;
    const k = f.life < 20 ? Math.max(0.35, f.life / 20) : 1;
    ctx.fillStyle = "#e8631c";
    ctx.beginPath(); ctx.ellipse(sx, sy - 6, 9 * k, 15 * fl * k, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#f7b52c";
    ctx.beginPath(); ctx.ellipse(sx, sy - 4, 6 * k, 10 * fl * k, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff0a6";
    ctx.beginPath(); ctx.ellipse(sx, sy - 2, 3 * k, 5 * fl * k, 0, 0, TAU); ctx.fill();
  }

  function drawNode(n, camx, camy) {
    const sx = n.x - camx + (n.shake > 0 ? Math.sin(S.t * 60) * 2 : 0);
    const sy = n.y - camy;
    const dead = n.regrow > 0;

    if (n.type === "tree") {
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.beginPath(); ctx.ellipse(sx, sy + 6, 22, 8, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "#6b4527";
      ctx.fillRect(sx - 5, sy - (dead ? 6 : 22), 10, dead ? 14 : 30);
      if (dead) {
        ctx.fillStyle = "#8a6038";
        ctx.beginPath(); ctx.ellipse(sx, sy - 6, 7, 3.5, 0, 0, TAU); ctx.fill();
        return;
      }
      const s = 0.9 + n.seed * 0.3;
      ctx.fillStyle = "#1f4a27";
      ctx.beginPath(); ctx.arc(sx, sy - 34 * s, 26 * s, 0, TAU); ctx.fill();
      ctx.fillStyle = "#2a5f31";
      ctx.beginPath(); ctx.arc(sx - 9 * s, sy - 26 * s, 17 * s, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(sx + 10 * s, sy - 28 * s, 16 * s, 0, TAU); ctx.fill();
      ctx.fillStyle = "#37773e";
      ctx.beginPath(); ctx.arc(sx - 4 * s, sy - 42 * s, 12 * s, 0, TAU); ctx.fill();
    } else if (n.type === "rock") {
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      ctx.beginPath(); ctx.ellipse(sx, sy + 8, 22, 7, 0, 0, TAU); ctx.fill();
      const sc = dead ? 0.45 : 1;
      ctx.fillStyle = dead ? "#6a6e72" : "#80868c";
      ctx.beginPath();
      ctx.moveTo(sx - 20 * sc, sy + 8); ctx.lineTo(sx - 14 * sc, sy - 10 * sc);
      ctx.lineTo(sx + 2 * sc, sy - 18 * sc); ctx.lineTo(sx + 18 * sc, sy - 8 * sc);
      ctx.lineTo(sx + 22 * sc, sy + 8); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#a3a9ae";
      ctx.beginPath();
      ctx.moveTo(sx - 14 * sc, sy - 10 * sc); ctx.lineTo(sx + 2 * sc, sy - 18 * sc);
      ctx.lineTo(sx + 4 * sc, sy - 6 * sc); ctx.lineTo(sx - 8 * sc, sy - 2 * sc); ctx.closePath(); ctx.fill();
    } else if (n.type === "bush") {
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.beginPath(); ctx.ellipse(sx, sy + 8, 18, 6, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = "#2c6a34";
      ctx.beginPath(); ctx.arc(sx - 8, sy - 2, 11, 0, TAU); ctx.arc(sx + 8, sy - 2, 11, 0, TAU); ctx.arc(sx, sy - 9, 12, 0, TAU); ctx.fill();
      if (!dead) {
        ctx.fillStyle = "#d63a62";
        for (const [bx, by] of [[-8, -4], [5, -10], [9, 0], [-1, 1], [-3, -12]]) {
          ctx.beginPath(); ctx.arc(sx + bx, sy + by, 2.6, 0, TAU); ctx.fill();
        }
      }
    }
  }

  function drawWolf(w, camx, camy) {
    const sx = w.x - camx;
    const sy = w.y - camy;
    const sc = w.alpha ? 1.35 : 1;
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath(); ctx.ellipse(sx, sy + 8 * sc, 16 * sc, 6 * sc, 0, 0, TAU); ctx.fill();
    ctx.save();
    ctx.translate(sx, sy);
    ctx.scale(sc, sc);
    ctx.rotate(w.face);
    const body = w.hit > 0 ? "#ffffff" : w.alpha ? "#3d3f46" : "#7b7f86";
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.ellipse(-3, 0, 15, 8, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-17, 0); ctx.lineTo(-27, -3 + Math.sin(S.t * 8) * 2); ctx.lineTo(-17, 3); ctx.fill();
    ctx.beginPath(); ctx.ellipse(13, 0, 8, 6.5, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(10, -5); ctx.lineTo(13, -11); ctx.lineTo(16, -5); ctx.moveTo(10, 5); ctx.lineTo(13, 11); ctx.lineTo(16, 5); ctx.fill();
    ctx.fillStyle = w.alpha ? "#ff3b30" : "#ffd24a";
    ctx.fillRect(15, -3.5, 2.5, 2); ctx.fillRect(15, 1.5, 2.5, 2);
    ctx.fillStyle = "#1a1a1a";
    ctx.beginPath(); ctx.arc(20, 0, 1.8, 0, TAU); ctx.fill();
    ctx.restore();
    if (w.hp < w.max) {
      ctx.fillStyle = "rgba(0,0,0,0.6)";
      ctx.fillRect(sx - 16, sy - 26 * sc, 32, 4);
      ctx.fillStyle = "#d9534f";
      ctx.fillRect(sx - 16, sy - 26 * sc, 32 * Math.max(0, w.hp / w.max), 4);
    }
  }

  function drawPlayer(camx, camy) {
    const p = S.p;
    const sx = p.x - camx;
    const sy = p.y - camy;
    const bob = Math.sin(p.step * 2) * 1.5;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.beginPath(); ctx.ellipse(sx, sy + 11, 12, 5, 0, 0, TAU); ctx.fill();

    const fx = Math.cos(p.face);
    const fy = Math.sin(p.face);

    // arma
    const swing = p.atk > 0 ? 1 - p.atk / 0.2 : -1;
    const ang = swing >= 0 ? p.face - 1 + swing * 2 : p.face + 0.9;
    const len = S.gear.sword ? 34 : 20;
    ctx.lineCap = "round";
    ctx.strokeStyle = S.gear.sword ? "#dfe6ee" : "#8a6038";
    ctx.lineWidth = S.gear.sword ? 4 : 3;
    ctx.beginPath();
    ctx.moveTo(sx + Math.cos(ang) * 8, sy + Math.sin(ang) * 8 - 2);
    ctx.lineTo(sx + Math.cos(ang) * (8 + len), sy + Math.sin(ang) * (8 + len) - 2);
    ctx.stroke();
    if (swing >= 0) {
      ctx.strokeStyle = "rgba(255,255,255,0.55)";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(sx, sy - 2, 8 + len, p.face - 1, p.face - 1 + swing * 2);
      ctx.stroke();
    }

    ctx.fillStyle = p.hurt > 0 ? "#ff8a80" : S.gear.armor ? "#7a5230" : "#3b6fb0";
    ctx.beginPath(); ctx.arc(sx, sy + bob, 11, 0, TAU); ctx.fill();
    if (S.gear.armor) {
      ctx.strokeStyle = "#4b321c"; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy + bob, 11, 0, TAU); ctx.stroke();
    }
    ctx.fillStyle = "#e8bf98";
    ctx.beginPath(); ctx.arc(sx + fx * 3, sy + fy * 3 - 7 + bob, 7, 0, TAU); ctx.fill();
    ctx.fillStyle = "#3a2616";
    ctx.beginPath(); ctx.arc(sx + fx * 2, sy + fy * 2 - 9 + bob, 7, Math.PI, TAU); ctx.fill();
    if (S.gear.axe) {
      ctx.strokeStyle = "#8a6038"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(sx - 12, sy + 8); ctx.lineTo(sx - 12, sy - 8); ctx.stroke();
      ctx.fillStyle = "#b6bcc2";
      ctx.fillRect(sx - 17, sy - 9, 8, 6);
    }
  }

  function drawDarkness(camx, camy) {
    const a = darkness(S.clock);
    if (a <= 0.01) return;
    dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dctx.globalCompositeOperation = "source-over";
    dctx.clearRect(0, 0, W, H);
    dctx.fillStyle = `rgba(6,10,30,${a})`;
    dctx.fillRect(0, 0, W, H);
    dctx.globalCompositeOperation = "destination-out";

    const light = (x, y, r, strength) => {
      const g = dctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(0,0,0,${strength})`);
      g.addColorStop(0.55, `rgba(0,0,0,${strength * 0.6})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      dctx.fillStyle = g;
      dctx.fillRect(x - r, y - r, r * 2, r * 2);
    };
    light(S.p.x - camx, S.p.y - camy, 130, 0.85);
    for (const f of S.fires) {
      const fl = 1 + Math.sin(S.t * 11 + f.x) * 0.05;
      light(f.x - camx, f.y - camy, 210 * fl * (f.life < 20 ? Math.max(0.4, f.life / 20) : 1), 1);
    }
    dctx.globalCompositeOperation = "source-over";
    ctx.drawImage(dark, 0, 0, W, H);
  }

  function drawMinimap() {
    const size = W < 640 ? 84 : 120;
    const x0 = W - size - 12;
    const y0 = W < 640 ? 66 : 70;
    const k = size / WORLD;
    ctx.fillStyle = "rgba(20,15,10,0.78)";
    ctx.strokeStyle = "rgba(232,217,176,0.25)";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x0, y0, size, size, 8); ctx.fill(); ctx.stroke();
    for (const n of S.nodes) {
      if (n.type === "water") ctx.fillStyle = "#3a82ad";
      else if (n.type === "tree") ctx.fillStyle = "rgba(70,140,70,0.7)";
      else continue;
      const r = n.type === "water" ? Math.max(2, n.r * k) : 1;
      ctx.beginPath(); ctx.arc(x0 + n.x * k, y0 + n.y * k, r, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = "#f2a93b";
    for (const f of S.fires) ctx.fillRect(x0 + f.x * k - 1.5, y0 + f.y * k - 1.5, 3, 3);
    ctx.fillStyle = "#ff5a50";
    for (const w of S.wolves) ctx.fillRect(x0 + w.x * k - 1.5, y0 + w.y * k - 1.5, 3, 3);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(x0 + S.p.x * k, y0 + S.p.y * k, 3, 0, TAU); ctx.fill();
  }

  // ---------- Interfaz ----------
  const bars = {
    hp: [$("hpBar"), $("hpTxt")],
    food: [$("foodBar"), $("foodTxt")],
    water: [$("waterBar"), $("waterTxt")],
    stam: [$("stamBar"), $("stamTxt")]
  };
  const invEls = {};
  const craftEls = {};

  function buildUI() {
    const inv = $("inv");
    for (const k in ITEMS) {
      const chip = document.createElement("div");
      chip.className = "chip";
      chip.innerHTML = `<i style="background:${ITEMS[k].color}"></i><span>${ITEMS[k].name}</span><b>0</b>`;
      inv.appendChild(chip);
      invEls[k] = chip.querySelector("b");
    }
    const craftBox = $("craft");
    RECIPES.forEach((r, i) => {
      const b = document.createElement("button");
      b.type = "button";
      const cost = Object.entries(r.cost).map(([k, v]) => v + " " + ITEMS[k].name.toLowerCase()).join(", ");
      b.innerHTML = `<b><kbd>${i + 1}</kbd>${r.name}</b><small>${cost}</small>`;
      b.title = r.tip;
      b.addEventListener("click", () => craft(r.id));
      craftBox.appendChild(b);
      craftEls[r.id] = b;
    });
  }

  function renderUI() {
    if (!S) return;
    const p = S.p;
    const set = (key, val, max) => {
      bars[key][0].style.width = clamp((val / max) * 100, 0, 100) + "%";
      bars[key][1].textContent = Math.ceil(val);
    };
    set("hp", p.hp, p.maxHp);
    set("food", p.hunger, 100);
    set("water", p.thirst, 100);
    set("stam", p.stamina, 100);
    $("lvl").textContent = p.level;
    $("xpBar").style.width = (p.xp / (30 + p.level * 25)) * 100 + "%";
    $("dayTxt").textContent = "Día " + S.day;
    $("phaseTxt").textContent = phaseName(S.clock);
    for (const k in invEls) invEls[k].textContent = S.inv[k];
    for (const r of RECIPES) {
      const b = craftEls[r.id];
      const done = r.once && S.gear[r.id];
      b.classList.toggle("done", !!done);
      b.classList.toggle("off", !done && !canCraft(r));
      b.setAttribute("aria-disabled", String(!canCraft(r)));
    }
  }

  function showOverlay({ title, text, stats, button }) {
    $("ovTitle").textContent = title;
    $("ovText").textContent = text;
    const list = $("ovStats");
    if (stats) {
      list.hidden = false;
      list.innerHTML = stats.map(([l, v]) => `<li><b>${v}</b>${l}</li>`).join("");
      $("ovKeys").hidden = true;
    } else {
      list.hidden = true;
      $("ovKeys").hidden = false;
    }
    $("startBtn").textContent = button;
    $("overlay").hidden = false;
    $("startBtn").focus();
  }

  // ---------- Bucle y entrada ----------
  function frame(now) {
    requestAnimationFrame(frame);
    if (!S) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (running) update(dt);
    render();
  }

  function start() {
    newGame();
    $("overlay").hidden = true;
    running = true;
    last = performance.now();
  }

  function togglePause() {
    if (!S || S.over) return;
    if (running) {
      running = false;
      showOverlay({ title: "Pausa", text: "El mundo espera. Los lobos también.", button: "Continuar" });
      $("startBtn").dataset.mode = "resume";
    } else if ($("startBtn").dataset.mode === "resume") {
      resume();
    }
  }

  function resume() {
    $("startBtn").dataset.mode = "";
    $("overlay").hidden = true;
    running = true;
    last = performance.now();
  }

  $("startBtn").addEventListener("click", () => {
    if ($("startBtn").dataset.mode === "resume") resume();
    else start();
  });

  window.addEventListener("keydown", (e) => {
    if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
    if (e.repeat) { keys[e.code] = true; return; }
    keys[e.code] = true;
    if (!running || !S) {
      if (e.code === "KeyP") togglePause();
      return;
    }
    if (e.code === "KeyE") interact();
    else if (e.code === "Space") attack();
    else if (e.code === "KeyF") eat();
    else if (e.code === "KeyP" || e.code === "Escape") togglePause();
    else if (/^Digit[1-5]$/.test(e.code)) craft(RECIPES[Number(e.code.slice(5)) - 1].id);
  });
  window.addEventListener("keyup", (e) => { keys[e.code] = false; });
  window.addEventListener("blur", () => {
    for (const k in keys) keys[k] = false;
    if (running) togglePause();
  });

  canvas.addEventListener("pointerdown", (e) => {
    if (!running || e.pointerType === "touch") return;
    mouse = { x: e.clientX, y: e.clientY };
    attack(Math.atan2(mouse.y - H / 2, mouse.x - W / 2));
  });

  // Controles táctiles
  if (window.matchMedia("(pointer: coarse)").matches) $("touch").hidden = false;
  const stick = $("stick");
  const knob = $("knob");
  let stickId = null;
  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    touch.x = Math.abs(dx) < 0.15 ? 0 : dx;
    touch.y = Math.abs(dy) < 0.15 ? 0 : dy;
    knob.style.transform = `translate(${dx * 36}px, ${dy * 36}px)`;
  };
  stick.addEventListener("pointerdown", (e) => { stickId = e.pointerId; stick.setPointerCapture(e.pointerId); moveStick(e); });
  stick.addEventListener("pointermove", (e) => { if (e.pointerId === stickId) moveStick(e); });
  const endStick = (e) => {
    if (e.pointerId !== stickId) return;
    stickId = null; touch.x = 0; touch.y = 0; knob.style.transform = "";
  };
  stick.addEventListener("pointerup", endStick);
  stick.addEventListener("pointercancel", endStick);

  const hold = (id, prop) => {
    const el = $(id);
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); touch[prop] = true; });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) el.addEventListener(ev, () => { touch[prop] = false; });
  };
  hold("tUse", "use");
  hold("tRun", "run");
  $("tAtk").addEventListener("pointerdown", (e) => { e.preventDefault(); if (running) attack(); });
  $("tEat").addEventListener("pointerdown", (e) => { e.preventDefault(); if (running) eat(); });

  buildUI();
  S = null;
  requestAnimationFrame(frame);

  // Estado de depuración para pruebas automáticas
  window.__juego = { get state() { return S; }, start };
})();
