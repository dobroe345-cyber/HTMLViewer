/* Пример игры: ходьба и бег. Используется как демо и как заготовка нового файла. */
self.DEMO_GAME = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover">
<title>Демо: ходьба и бег</title>
<style>
  html, body { margin: 0; height: 100%; overflow: hidden; background: #111; touch-action: none; }
  canvas { display: block; }
</style>
</head>
<body>
<canvas id="c"></canvas>
<script>
const c = document.getElementById('c'), g = c.getContext('2d');
const keys = {};
const player = { x: 0, y: 0, step: 0 };
addEventListener('keydown', e => keys[e.code] = true);
addEventListener('keyup', e => keys[e.code] = false);
function resize() { c.width = innerWidth; c.height = innerHeight; }
addEventListener('resize', resize); resize();

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  const running = keys.ShiftLeft;
  const speed = running ? 260 : 130;   // бег и ходьба
  let mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  let my = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0);
  const len = Math.hypot(mx, my) || 1;
  player.x += mx / len * speed * dt;
  player.y += my / len * speed * dt;
  if (mx || my) player.step += dt * (running ? 16 : 9);

  const w = c.width, h = c.height;
  g.fillStyle = '#1b1b1e'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#333'; g.lineWidth = 1;
  for (let x = ((-player.x % 60) + 60) % 60; x < w; x += 60) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
  for (let y = ((-player.y % 60) + 60) % 60; y < h; y += 60) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }

  const swing = (mx || my) ? Math.sin(player.step) * 9 : 0;
  g.save(); g.translate(w / 2, h / 2);
  g.strokeStyle = '#eee'; g.lineWidth = 6; g.lineCap = 'round';
  g.beginPath();
  g.moveTo(0, -10); g.lineTo(0, 14);
  g.moveTo(0, 14); g.lineTo(-8 + swing, 34);
  g.moveTo(0, 14); g.lineTo(8 - swing, 34);
  g.moveTo(0, -4); g.lineTo(-14, 6 - swing);
  g.moveTo(0, -4); g.lineTo(14, 6 + swing);
  g.stroke();
  g.fillStyle = '#eee'; g.beginPath(); g.arc(0, -22, 10, 0, 7); g.fill();
  g.restore();

  g.fillStyle = '#aaa'; g.font = '14px system-ui'; g.textAlign = 'center';
  g.fillText(running ? 'БЕГ' : 'ХОДЬБА — зажмите БЕГ (Shift)', w / 2, h / 2 + 62);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
</scr` + `ipt>
</body>
</html>
`;
