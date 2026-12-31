#!/usr/bin/env bash
# Собирает каждую папку games/<имя>/ в dist/<имя>.zip (запускается на GitHub).
#   C++  : *.cpp + SDL2  -> Emscripten
#   Rust : Cargo.toml    -> wasm32 (macroquad или wasm-bindgen)
set -uo pipefail
ROOT=$PWD
OUT=$ROOT/dist
rm -rf "$OUT"; mkdir -p "$OUT"
RESULTS=$(mktemp)

install_emsdk() {
  [ -f /tmp/emsdk/emsdk_env.sh ] || git clone -q --depth 1 https://github.com/emscripten-core/emsdk /tmp/emsdk
  command -v em++ >/dev/null && return
  /tmp/emsdk/emsdk install latest && /tmp/emsdk/emsdk activate latest
}

build_cpp() {   # $1 = папка игры, $2 = куда складывать
  install_emsdk > /dev/null 2>&1
  set +u; export EMSDK_QUIET=1; source /tmp/emsdk/emsdk_env.sh; set -u
  local sources=() extra=()
  while IFS= read -r -d '' f; do sources+=("$f"); done < <(find "$1" -name '*.cpp' -print0)
  [ -d "$1/assets" ] && extra+=(--preload-file "$1/assets@/assets")
  # свои ключи компилятора можно перечислить в games/<имя>/flags.txt
  [ -f "$1/flags.txt" ] && read -r -a more < <(tr '\n' ' ' < "$1/flags.txt") && extra+=("${more[@]}")
  em++ "${sources[@]}" -O2 -std=c++17 -sUSE_SDL=2 -sMAX_WEBGL_VERSION=2 -sALLOW_MEMORY_GROWTH=1 -sASYNCIFY \
    "${extra[@]}" --shell-file "$ROOT/tools/shell.html" -o "$2/index.html"
}

build_rust() {
  rustup target add wasm32-unknown-unknown
  local target=/tmp/rust-target/$(basename "$1")
  cargo build --release --target wasm32-unknown-unknown --manifest-path "$1/Cargo.toml" --target-dir "$target"
  local wasm
  wasm=$(find "$target/wasm32-unknown-unknown/release" -maxdepth 1 -name '*.wasm' | head -1)
  [ -n "$wasm" ] || { echo "Не получился .wasm: нужен src/main.rs"; return 1; }

  local lock="$1/Cargo.lock"
  [ -f "$lock" ] || lock="$ROOT/Cargo.lock"
  if grep -q '^name = "wasm-bindgen"$' "$lock"; then
    local ver
    ver=$(grep -A1 '^name = "wasm-bindgen"$' "$lock" | sed -n 's/^version = "\(.*\)"$/\1/p')
    cargo install wasm-bindgen-cli --version "$ver" --locked
    wasm-bindgen --target web --no-typescript --out-dir "$2" --out-name game "$wasm"
    cp "$ROOT/tools/bindgen.html" "$2/index.html"
  else
    cp "$wasm" "$2/game.wasm"
    curl -fsSL https://not-fl3.github.io/miniquad-samples/mq_js_bundle.js -o "$2/mq_js_bundle.js"
    cp "$ROOT/tools/macroquad.html" "$2/index.html"
  fi
  [ -d "$1/assets" ] && cp -r "$1/assets" "$2/assets"
  return 0
}

for dir in "$ROOT"/games/*/; do
  [ -d "$dir" ] || continue
  dir=${dir%/}
  name=$(basename "$dir")
  work=$(mktemp -d)
  if [ -f "$dir/Cargo.toml" ]; then kind=build_rust
  elif [ -n "$(find "$dir" -name '*.cpp' -print -quit)" ]; then kind=build_cpp
  else continue; fi

  echo "=== $name ($kind)"
  ( set -e; $kind "$dir" "$work"; [ -f "$dir/index.html" ] && cp "$dir/index.html" "$work/index.html"; true ) > "$OUT/$name.log" 2>&1
  code=$?
  if [ $code -eq 0 ]; then
    (cd "$work" && zip -qr "$OUT/$name.zip" .)
    rm "$OUT/$name.log"
    printf '%s\t%s\t%s\n' "$name" ok "$(git rev-parse "HEAD:games/$name")" >> "$RESULTS"
  else
    tail -40 "$OUT/$name.log"
    printf '%s\t%s\t%s\n' "$name" fail "$(git rev-parse "HEAD:games/$name")" >> "$RESULTS"
  fi
done

python3 - "$RESULTS" "$OUT/list.json" <<'PY'
import json, sys
games = []
for line in open(sys.argv[1], encoding='utf-8'):
    name, state, src = line.rstrip('\n').split('\t')
    ok = state == 'ok'
    games.append({'name': name, 'ok': ok, 'file': name + ('.zip' if ok else '.log'), 'src': src})
json.dump(games, open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False)
print(games)
PY
