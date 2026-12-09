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

export function dustForFinder(color) {
  sprinkle(shades(color), ".secret-row", { duration: 1900, count: 72, mode: "fall" });
}

export function dustForBox(color) {
  sprinkle(shades(color || "#F7F6FA"), ".gift", { duration: 1700, delay: 200, count: 48, mode: "burst" });
}

function shades(hex) {
  const base = safeHex(hex);
  return [base, mix(base, "#ffffff", 0.4), mix(base, "#ffffff", 0.72), "#ffffff"];
}

function safeHex(hex) {
  return /^#[0-9a-fA-F]{6}$/.test(String(hex || "")) ? String(hex) : "#3B82F6";
}

function mix(hex, other, amount) {
  const a = rgb(hex);
  const b = rgb(other);
  const channel = (index) => Math.round(a[index] + (b[index] - a[index]) * amount);
  return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
}

function rgb(hex) {
  const value = hex.replace("#", "");
  return [0, 2, 4].map((start) => parseInt(value.slice(start, start + 2), 16) || 255);
}

function sprinkle(colors, selector, options) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  clearTimeout(pending);
  pending = setTimeout(() => {
    pending = 0;
    const target = document.querySelector(selector);
    if (!target) return;
    spawn(target, colors, options);
  }, options.delay || 0);
}

function spawn(target, colors, { duration, count, mode }) {
  cancelAnimationFrame(frame);
  canvas?.remove();
  const rect = target.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return;
  const pad = 56;
  const width = rect.width + pad * 2;
  const height = rect.height + pad * 2;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const node = document.createElement("canvas");
  node.className = "dust";
  node.setAttribute("aria-hidden", "true");
  node.width = Math.ceil(width * dpr);
  node.height = Math.ceil(height * dpr);
  node.style.width = `${width}px`;
  node.style.height = `${height}px`;
  node.style.left = `${rect.left - pad}px`;
  node.style.top = `${rect.top - pad}px`;
  document.body.appendChild(node);
  canvas = node;
  const ctx = node.getContext("2d");
  ctx.scale(dpr, dpr);
  const specks = Array.from({ length: count }, () => speck(width, height, pad, rect, colors, mode));
  const started = performance.now();
  const draw = (now) => {
    const t = (now - started) / 1000;
    ctx.clearRect(0, 0, width, height);
    let alive = false;
    for (const item of specks) {
      const age = t - item.delay;
      if (age < 0) {
        alive = true;
        continue;
      }
      if (age > item.life) continue;
      alive = true;
      const fade = 1 - age / item.life;
      const twinkle = 0.55 + 0.45 * Math.abs(Math.sin(age * 16 + item.phase));
      const x = item.x + item.vx * age;
      const y = item.y + item.vy * age + item.g * age * age;
      ctx.fillStyle = item.color;
      ctx.globalAlpha = Math.max(0, fade * twinkle * 0.4);
      ctx.beginPath();
      ctx.arc(x, y, item.size * 2.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = Math.max(0, fade * twinkle);
      ctx.beginPath();
      ctx.arc(x, y, item.size, 0, Math.PI * 2);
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

function speck(width, height, pad, rect, colors, mode) {
  const color = colors[Math.floor(Math.random() * colors.length)];
  const phase = Math.random() * Math.PI * 2;
  if (mode === "burst") {
    const angle = Math.random() * Math.PI * 2;
    const speed = 28 + Math.random() * 70;
    return {
      x: width / 2,
      y: height / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 12,
      g: 22,
      life: 0.8 + Math.random() * 0.7,
      delay: Math.random() * 0.18,
      size: 2.8 + Math.random() * 3.4,
      color,
      phase,
    };
  }
  return {
    x: pad * 0.35 + Math.random() * (rect.width + pad),
    y: Math.random() * pad,
    vx: (Math.random() - 0.5) * 28,
    vy: 22 + Math.random() * 46,
    g: 10,
    life: 0.9 + Math.random() * 0.8,
    delay: Math.random() * 0.45,
    size: 2.6 + Math.random() * 3.6,
    color,
    phase,
  };
}
