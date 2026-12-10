const GOLD = ["#D4A537", "#F0D078", "#8C6B1F"];

let pending = 0;
let frame = 0;
let canvas = null;

export function clearDust() {
  clearTimeout(pending);
  pending = 0;
  cancelAnimationFrame(frame);
  frame = 0;
  canvas?.remove();
  canvas = null;
}

export function dustForSolve() {
  if (reduced()) return;
  const word = document.querySelector(".solve-word");
  const top = word ? Math.max(0, word.getBoundingClientRect().top - 28) : 48;
  launchFirework(8, top, Math.max(200, window.innerWidth - 16), 300, 2200);
}

export function dustForFinder() {
  if (reduced()) return;
  const row = document.querySelector(".secret-row");
  if (!row) return;
  const rect = row.getBoundingClientRect();
  launchSparks(rect.left + rect.width / 2, rect.top + rect.height / 2, 3800);
}

export function dustForBox() {
  if (reduced()) return;
  const gift = document.querySelector(".gift");
  if (!gift) return;
  const rect = gift.getBoundingClientRect();
  const pad = 70;
  launchFirework(
    rect.left + rect.width / 2 - pad,
    rect.top + rect.height / 2 - pad,
    pad * 2,
    pad * 2,
    1200,
    { bursts: 1, count: 18, gravity: 70, fromCenter: true, scale: 0.45 },
  );
}

function reduced() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function launchFirework(left, top, width, height, duration, options = {}) {
  clearDust();
  const bursts = options.bursts || 3;
  const count = options.count || 24;
  const gravity = options.gravity || 220;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const node = document.createElement("canvas");
  node.className = "dust";
  node.setAttribute("aria-hidden", "true");
  node.width = Math.ceil(width * dpr);
  node.height = Math.ceil(height * dpr);
  node.style.width = `${width}px`;
  node.style.height = `${height}px`;
  node.style.left = `${left}px`;
  node.style.top = `${top}px`;
  document.body.appendChild(node);
  canvas = node;
  const ctx = node.getContext("2d");
  ctx.scale(dpr, dpr);
  const originX = width / 2;
  const originY = options.fromCenter ? height / 2 : height - 4;
  const scale = options.scale || 1;
  const sparks = [];
  for (let burst = 0; burst < bursts; burst += 1) {
    const delay = burst * 0.22;
    const many = count + (burst === 1 ? 6 : 0);
    for (let i = 0; i < many; i += 1) {
      const angle = options.fromCenter
        ? Math.random() * Math.PI * 2
        : -Math.PI * (0.08 + Math.random() * 0.84);
      const speed = 70 + Math.random() * 150;
      sparks.push({
        x: originX,
        y: originY,
        px: originX,
        py: originY,
        vx: Math.cos(angle) * speed * scale,
        vy: Math.sin(angle) * speed * scale,
        g: gravity,
        life: 0.55 + Math.random() * 0.55,
        delay,
        size: 1.7 + Math.random() * 2.1,
        color: GOLD[i % GOLD.length],
      });
    }
  }
  const started = performance.now();
  const draw = (now) => {
    const t = (now - started) / 1000;
    ctx.clearRect(0, 0, width, height);
    let alive = false;
    for (const spark of sparks) {
      const age = t - spark.delay;
      if (age < 0) {
        alive = true;
        continue;
      }
      if (age > spark.life) continue;
      alive = true;
      const x = spark.x + spark.vx * age;
      const y = spark.y + spark.vy * age + 0.5 * spark.g * age * age;
      if (y > height + 8) continue;
      const fade = 1 - age / spark.life;
      ctx.strokeStyle = spark.color;
      ctx.fillStyle = spark.color;
      ctx.globalAlpha = Math.max(0, fade * 0.55);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(spark.px, spark.py);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.globalAlpha = Math.max(0, fade);
      ctx.beginPath();
      ctx.arc(x, y, spark.size, 0, Math.PI * 2);
      ctx.fill();
      spark.px = x;
      spark.py = y;
    }
    ctx.globalAlpha = 1;
    if (alive && t < duration / 1000 && canvas === node) frame = requestAnimationFrame(draw);
    else if (canvas === node) {
      node.remove();
      canvas = null;
      frame = 0;
    }
  };
  frame = requestAnimationFrame(draw);
}

const SPARK = ["#FFE58A", "#FFD24D", "#F6BE2E", "#FFC933"];

function launchSparks(cx, cy, duration) {
  clearDust();
  const width = window.innerWidth;
  const height = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const node = document.createElement("canvas");
  node.className = "dust";
  node.setAttribute("aria-hidden", "true");
  node.width = Math.ceil(width * dpr);
  node.height = Math.ceil(height * dpr);
  node.style.width = `${width}px`;
  node.style.height = `${height}px`;
  node.style.left = "0px";
  node.style.top = "0px";
  document.body.appendChild(node);
  canvas = node;
  const ctx = node.getContext("2d");
  ctx.scale(dpr, dpr);
  const sparks = [];
  const bursts = [
    { delay: 0, count: 34 },
    { delay: 0.45, count: 26 },
    { delay: 0.9, count: 22 },
    { delay: 1.55, count: 20 },
    { delay: 2.15, count: 16 },
  ];
  for (const burst of bursts) {
    for (let i = 0; i < burst.count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 120 + Math.random() * 230;
      sparks.push({
        x: cx + (Math.random() - 0.5) * 60,
        y: cy + (Math.random() - 0.5) * 16,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 40,
        g: 260,
        life: 0.7 + Math.random() * 0.6,
        delay: burst.delay + Math.random() * 0.08,
        size: 2.3 + Math.random() * 1.3,
        color: SPARK[i % SPARK.length],
        twinkle: Math.random() * Math.PI * 2,
      });
    }
  }
  const started = performance.now();
  const draw = (now) => {
    const t = (now - started) / 1000;
    ctx.clearRect(0, 0, width, height);
    let alive = false;
    ctx.lineCap = "round";
    for (const spark of sparks) {
      const age = t - spark.delay;
      if (age < 0) { alive = true; continue; }
      if (age > spark.life) continue;
      alive = true;
      const pos = (a) => ({
        x: spark.x + spark.vx * a,
        y: spark.y + spark.vy * a + 0.5 * spark.g * a * a,
      });
      const head = pos(age);
      const tail = pos(Math.max(0, age - 0.08));
      const fade = 1 - age / spark.life;
      const flicker = 0.65 + 0.35 * Math.sin(age * 38 + spark.twinkle);
      // warm outline so the spark stands out on the light board
      ctx.strokeStyle = "#D99A12";
      ctx.globalAlpha = Math.max(0, fade * 0.55);
      ctx.lineWidth = spark.size * 0.85 + 1.3;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();
      // thin bright trail
      ctx.strokeStyle = spark.color;
      ctx.globalAlpha = Math.max(0, fade * 0.9);
      ctx.lineWidth = spark.size * 0.72;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();
      // glowing head
      ctx.globalAlpha = Math.max(0, fade * flicker * 0.5);
      ctx.fillStyle = "#FFD95C";
      ctx.beginPath();
      ctx.arc(head.x, head.y, spark.size * 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.max(0, fade * flicker);
      ctx.fillStyle = "#FFFDF2";
      ctx.beginPath();
      ctx.arc(head.x, head.y, spark.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (alive && t < duration / 1000 && canvas === node) frame = requestAnimationFrame(draw);
    else if (canvas === node) {
      node.remove();
      canvas = null;
      frame = 0;
    }
  };
  frame = requestAnimationFrame(draw);
}
