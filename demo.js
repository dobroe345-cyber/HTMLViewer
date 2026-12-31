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

/* Заготовки для других языков */
self.DEMOS = {
  html: self.DEMO_GAME,
  cpp: "// Демо на C++ (SDL2): ходьба — WASD, бег — Shift, прыжок — пробел.\n#include <SDL.h>\n#include <emscripten.h>\n#include <cmath>\n\nstatic SDL_Renderer* renderer;\nstatic float px = 480, py = 270, jump = 0, vz = 0, step = 0;\nstatic Uint32 last = 0;\n\nstatic void rect(int x, int y, int w, int h, int c) {\n    SDL_SetRenderDrawColor(renderer, c, c, c, 255);\n    SDL_Rect r{x, y, w, h};\n    SDL_RenderFillRect(renderer, &r);\n}\n\nstatic void frame() {\n    SDL_Event e;\n    while (SDL_PollEvent(&e)) {}\n\n    Uint32 now = SDL_GetTicks();\n    float dt = std::fmin((now - last) / 1000.0f, 0.05f);\n    last = now;\n\n    const Uint8* k = SDL_GetKeyboardState(nullptr);\n    bool run = k[SDL_SCANCODE_LSHIFT];\n    float speed = run ? 320.0f : 160.0f;\n    float mx = k[SDL_SCANCODE_D] - k[SDL_SCANCODE_A];\n    float my = k[SDL_SCANCODE_S] - k[SDL_SCANCODE_W];\n    px += mx * speed * dt;\n    py += my * speed * dt;\n    if (mx != 0 || my != 0) step += dt * (run ? 16 : 9);\n    if (k[SDL_SCANCODE_SPACE] && jump <= 0) vz = 360;\n    jump += vz * dt;\n    vz -= 900 * dt;\n    if (jump < 0) { jump = 0; vz = 0; }\n\n    SDL_SetRenderDrawColor(renderer, 27, 27, 30, 255);\n    SDL_RenderClear(renderer);\n    for (int x = 0; x < 960; x += 80) rect(x, 0, 1, 540, 52);\n    for (int y = 0; y < 540; y += 80) rect(0, y, 960, 1, 52);\n\n    int x = static_cast<int>(px), y = static_cast<int>(py - jump);\n    int swing = (mx != 0 || my != 0) ? static_cast<int>(std::sin(step) * 10) : 0;\n    rect(x - 14, static_cast<int>(py) + 34, 28, 6, 12);   // тень\n    rect(x - 11, y - 44, 22, 22, 235);                    // голова\n    rect(x - 9, y - 20, 18, 30, 235);                     // тело\n    rect(x - 9 + swing, y + 10, 7, 26, 200);              // ноги\n    rect(x + 2 - swing, y + 10, 7, 26, 200);\n    SDL_RenderPresent(renderer);\n}\n\nint main() {\n    SDL_Init(SDL_INIT_VIDEO);\n    SDL_Window* window;\n    SDL_CreateWindowAndRenderer(960, 540, 0, &window, &renderer);\n    last = SDL_GetTicks();\n    emscripten_set_main_loop(frame, 0, 1);\n    return 0;\n}\n",
  rs: "// Демо на Rust (macroquad): ходьба — WASD, бег — Shift.\nuse macroquad::prelude::*;\n\n#[macroquad::main(\"Rust demo\")]\nasync fn main() {\n    let mut pos = vec2(0.0, 0.0);\n    let mut step = 0.0_f32;\n    loop {\n        let run = is_key_down(KeyCode::LeftShift);\n        let speed = if run { 320.0 } else { 160.0 };\n        let mut dir = vec2(0.0, 0.0);\n        if is_key_down(KeyCode::W) { dir.y -= 1.0; }\n        if is_key_down(KeyCode::S) { dir.y += 1.0; }\n        if is_key_down(KeyCode::A) { dir.x -= 1.0; }\n        if is_key_down(KeyCode::D) { dir.x += 1.0; }\n        let moving = dir != Vec2::ZERO;\n        if moving {\n            pos += dir.normalize() * speed * get_frame_time();\n            step += get_frame_time() * if run { 16.0 } else { 9.0 };\n        }\n\n        clear_background(Color::from_rgba(27, 27, 30, 255));\n        let (w, h) = (screen_width(), screen_height());\n        let mut x = (-pos.x).rem_euclid(80.0);\n        while x < w { draw_line(x, 0.0, x, h, 1.0, DARKGRAY); x += 80.0; }\n        let mut y = (-pos.y).rem_euclid(80.0);\n        while y < h { draw_line(0.0, y, w, y, 1.0, DARKGRAY); y += 80.0; }\n\n        let (cx, cy) = (w / 2.0, h / 2.0);\n        let swing = if moving { step.sin() * 10.0 } else { 0.0 };\n        draw_circle(cx, cy - 28.0, 11.0, WHITE);\n        draw_line(cx, cy - 18.0, cx, cy + 10.0, 7.0, WHITE);\n        draw_line(cx, cy + 10.0, cx - 9.0 + swing, cy + 36.0, 6.0, LIGHTGRAY);\n        draw_line(cx, cy + 10.0, cx + 9.0 - swing, cy + 36.0, 6.0, LIGHTGRAY);\n        next_frame().await\n    }\n}\n",
  py: "# Ходьба: WASD, бег: Shift\nimport pygame\n\npygame.init()\nscreen = pygame.display.set_mode((960, 540))\nclock = pygame.time.Clock()\nx, y, step = 480.0, 270.0, 0.0\n\nrunning = True\nwhile running:\n    dt = clock.tick(60) / 1000\n    for event in pygame.event.get():\n        if event.type == pygame.QUIT:\n            running = False\n\n    keys = pygame.key.get_pressed()\n    sprint = keys[pygame.K_LSHIFT]\n    speed = 320 if sprint else 160\n    mx = keys[pygame.K_d] - keys[pygame.K_a]\n    my = keys[pygame.K_s] - keys[pygame.K_w]\n    x += mx * speed * dt\n    y += my * speed * dt\n    if mx or my:\n        step += dt * (16 if sprint else 9)\n\n    screen.fill((27, 27, 30))\n    for gx in range(0, 960, 80):\n        pygame.draw.line(screen, (52, 52, 56), (gx, 0), (gx, 540))\n    for gy in range(0, 540, 80):\n        pygame.draw.line(screen, (52, 52, 56), (0, gy), (960, gy))\n    swing = 10 if (mx or my) and int(step) % 2 else 0\n    pygame.draw.circle(screen, (235, 235, 238), (x, y - 30), 12)\n    pygame.draw.line(screen, (235, 235, 238), (x, y - 20), (x, y + 10), 7)\n    pygame.draw.line(screen, (200, 200, 204), (x, y + 10), (x - 9 + swing, y + 36), 6)\n    pygame.draw.line(screen, (200, 200, 204), (x, y + 10), (x + 9 - swing, y + 36), 6)\n    pygame.display.flip()\n",
};
