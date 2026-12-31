/*
 * Проверка «это игра или нет».
 * Нужны все три признака: движок (или игровой цикл), управление, движение (ходьба/бег).
 * Это поиск по тексту кода, а не запуск, поэтому проверка приблизительная.
 */
(function (g) {
  'use strict';
  const CODE = /\.(html?|m?js|cjs|ts|jsx|tsx|cpp|cc|rs|py)$/i;
  const SOURCE = /\.(cpp|cc|rs|py)$/i;     // языки, которые сначала надо запустить особым образом
  const LIBRARY = /(^|\/)(node_modules|vendor)\/|\.min\.m?js$|(^|\/)(three|babylon|phaser|pixi|playcanvas|matter|cannon|cannon-es|ammo|howler|jquery|nipplejs|kaboom|kaplay|GLTFLoader|DRACOLoader|OrbitControls|PointerLockControls|FBXLoader)([.\-](module|core|[\d.]+))*\.m?js$/i;

  const ENGINE = [
    ['Three.js', /\bTHREE\s*\.|from\s*['"][^'"]*\bthree(\.module)?(\.min)?(\.js)?['"]|three(\.module)?(\.min)?\.js/],
    ['Babylon.js', /\bBABYLON\s*\.|babylon(\.min)?\.js|@babylonjs/],
    ['Phaser', /\bPhaser\s*\.|phaser(\.min)?\.js/],
    ['PixiJS', /\bPIXI\s*\.|pixi(\.min)?\.js/],
    ['Kaboom', /\bkaboom\s*\(|\bkaplay\s*\(/],
    ['PlayCanvas', /\bpc\.Application\b/],
    ['SDL2', /#include\s*<SDL|emscripten_set_main_loop/],
    ['macroquad', /\bmacroquad\b|next_frame\s*\(\s*\)/],
    ['pygame', /\b(import|from)\s+pygame\b/],
    ['свой игровой цикл', /requestAnimationFrame\s*\(|setAnimationLoop\s*\(|runRenderLoop\s*\(|setInterval\s*\(\s*(function\b|\(\s*\)\s*=>|[\w.]*(loop|update|tick|step|game|draw|frame)\w*)/i]
  ];
  const CONTROLS = [
    ['клавиатура', /['"`](keydown|keyup|keypress)['"`]|\bonkey(down|up|press)\s*=|createCursorKeys|input\.keyboard|SDL_GetKeyboardState|SDL_KEYDOWN|emscripten_set_keydown_callback|is_key_(down|pressed)|IsKeyDown|key\.get_pressed|pygame\.KEYDOWN|\bK_(w|a|s|d|UP|LEFT)\b|\bisKeyDown\s*\(|\bonKey(Down|Press)\s*\(/i],
    ['касания', /['"`](touchstart|touchmove|pointerdown|pointermove)['"`]|\bon(touchstart|touchmove|pointerdown|pointermove)\s*=|\bnipplejs\b|input\.on\s*\(\s*['"]pointer|SDL_FINGER|\bFINGER(DOWN|MOTION)\b|\btouches\s*\(\s*\)/i],
    ['мышь', /SDL_MOUSE|MOUSEBUTTONDOWN|is_mouse_button|['"`](mousedown|mousemove)['"`]|\bon(mousedown|mousemove)\s*=|PointerLockControls/i],
    ['геймпад', /getGamepads|gamepadconnected/]
  ];
  const WALK = [
    /\.position\.[xyz]\s*[+\-]=/,
    /\.position\.(add|addScaledVector|sub)\s*\(/,
    /(\b|\.)(x|y|z|px|py|pz|vx|vy|vz|dx|dz)\s*[+\-]=(?!=)/,
    /\b\w*(player|hero|char|pos)\w*[XYZ]\s*[+\-]=/i,
    /\.(x|y|z)\s*=\s*[\w.\[\]]+\.(x|y|z)\s*[+\-]/,
    /\bvelocity\b|setVelocity|setLinearVelocity|\.translate[XZ]\s*\(|moveForward|moveRight|moveWithCollisions|applyForce|applyImpulse|move(Player|Hero|Character)/i,
    /\b\w*(player|hero)\w*\.move\s*\(/i,
    /\b(pos|position|player\w*)\s*[+\-]=(?!=)|move_ip\s*\(/
  ];
  const RUN = /sprint|LSHIFT|LeftShift|KMOD_SHIFT|\brun(Speed|ning)?\b|isRunning|shiftKey|Shift(Left|Right)|['"]Shift['"]|\bбег/i;

  function strip(code) {
    return code
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/(^|[\s;{}(),=])\/\*[\s\S]*?\*\//g, '$1 ')
      .replace(/(^|[\s;{}(),])\/\/[^\n]*/g, '$1');
  }

  const stripPython = code => code.replace(/(^|\s)#[^\n]*/g, '$1');

  /* Как расположена игра: 'landscape', 'portrait' или 'any' (как держат телефон) */
  function orientation(code, engine, controls, build) {
    const said = /name=["'](?:screen-)?orientation["'][^>]*content=["'](landscape|portrait)/i.exec(code) ||
      /["']orientation["']\s*:\s*["'](landscape|portrait)/i.exec(code) ||
      /orientation\.lock\s*\(\s*["'](landscape|portrait)/i.exec(code);
    if (said) return said[1].toLowerCase();
    if (/поверните[^<"'`]{0,60}горизонт|rotate[^<"'`]{0,40}landscape/i.test(code)) return 'landscape';
    const size = /<canvas[^>]*\swidth=["']?(\d{3,4})["']?[^>]*\sheight=["']?(\d{3,4})/i.exec(code) ||
      /\.width\s*=\s*(\d{3,4})\s*[;,\n][\s\S]{0,80}?\.height\s*=\s*(\d{3,4})/.exec(code) ||
      /\bwidth\s*:\s*(\d{3,4})\s*,\s*height\s*:\s*(\d{3,4})/.exec(code) ||
      /set_mode\s*\(\s*[(\[]\s*(\d{3,4})\s*,\s*(\d{3,4})/.exec(code);
    if (size && +size[1] > size[2] * 1.15) return 'landscape';
    if (size && +size[2] > size[1] * 1.15) return 'portrait';
    const is3d = engine.some(e => /Three|Babylon|PlayCanvas/.test(e));
    return build || is3d || controls.includes('клавиатура') ? 'landscape' : 'any';
  }

  /* sources: [{path, text}], paths: все имена файлов (для готовых сборок Unity/Godot) */
  function analyze(sources, paths = []) {
    const code = sources.filter(s => !LIBRARY.test(s.path)).map(s => /\.py$/i.test(s.path) ? stripPython(s.text) : strip(s.text)).join('\n');
    const engine = ENGINE.filter(([, re]) => re.test(code)).map(([n]) => n);
    const controls = CONTROLS.filter(([, re]) => re.test(code)).map(([n]) => n);
    const walk = WALK.some(re => re.test(code));
    const run = RUN.test(code);
    const movement = walk ? (run ? ['ходьба', 'бег'] : ['ходьба']) : [];

    let build = null;
    const has = re => paths.some(p => re.test(p));
    if (has(/\.pck$/i) && has(/\.wasm$/i)) build = 'Godot';
    else if (has(/\.loader\.js$/i) && has(/\.wasm(\.(gz|br|unityweb))?$/i)) build = 'Unity';
    else if (has(/\.wasm$/i) && /\.wasm|WebAssembly|\bModule\b|<canvas/.test(code)) build = 'C++ / Rust (WebAssembly)';

    return {
      isGame: !!build || (engine.length > 0 && controls.length > 0 && movement.length > 0),
      build, engine, controls, movement,
      // в скомпилированной сборке код не прочитать — джойстик включаем
      keys: !!build || controls.includes('клавиатура'),
      touch: !build && controls.includes('касания'),
      orient: orientation(code, engine, controls, build)
    };
  }

  g.Detect = { analyze, CODE, SOURCE, LIBRARY };
})(self);
