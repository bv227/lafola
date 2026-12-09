const GOLD = ["#F6E27A", "#E8B84A", "#FFF4C2", "#D4A017"];
const SILVER = ["#E4EAF0", "#C5D0DC", "#9AABBC", "#D8E0E8"];
const GREEN = ["#8CC3A8", "#C9EBD9", "#5E9E7E", "#E5F6EC"];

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

export function dustForFinder(local) {
  sprinkle(local ? GOLD : SILVER, ".secret-row", { duration: 1500, count: 26, mode: "fall" });
}

export function dustForBox() {
  sprinkle(GREEN, ".gift", { duration: 1100, delay: 480, count: 18, mode: "burst" });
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
  const pad = 22;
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
    for (const speck of specks) {
      const age = t - speck.delay;
      if (age < 0) {
        alive = true;
        continue;
      }
      if (age > speck.life) continue;
      alive = true;
      const fade = 1 - age / speck.life;
      ctx.globalAlpha = Math.max(0, fade);
      ctx.fillStyle = speck.color;
      ctx.beginPath();
      ctx.arc(
        speck.x + speck.vx * age,
        speck.y + speck.vy * age + speck.g * age * age,
        speck.size,
        0,
        Math.PI * 2,
      );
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
  if (mode === "burst") {
    const angle = Math.random() * Math.PI * 2;
    const speed = 16 + Math.random() * 46;
    return {
      x: width / 2,
      y: height / 2,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 8,
      g: 18,
      life: 0.55 + Math.random() * 0.45,
      delay: Math.random() * 0.12,
      size: 1.2 + Math.random() * 1.8,
      color,
    };
  }
  return {
    x: pad + Math.random() * rect.width,
    y: Math.random() * pad,
    vx: (Math.random() - 0.5) * 14,
    vy: 16 + Math.random() * 28,
    g: 8,
    life: 0.7 + Math.random() * 0.6,
    delay: Math.random() * 0.35,
    size: 1.1 + Math.random() * 1.7,
    color,
  };
}
