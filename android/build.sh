#!/usr/bin/env bash
# Собирает APK без Gradle. Нужны Android SDK (ANDROID_HOME) и JDK.
set -euo pipefail
cd "$(dirname "$0")"
SDK=${ANDROID_HOME:?нужен ANDROID_HOME}
BT=$(ls -d "$SDK"/build-tools/* | sort -V | tail -1)
JAR="$SDK/platforms/android-34/android.jar"
VERSION=${VERSION:-1}
OUT=out
rm -rf "$OUT"; mkdir -p "$OUT/assets/www/icons" "$OUT/classes" "$OUT/dex"

for f in index.html style.css app.js db.js zip.js detect.js demo.js github.js backup.js sw.js py.html pyrun.py \
         manifest.webmanifest icon-180.png icon-192.png icon-512.png; do
  cp "../$f" "$OUT/assets/www/"
done
cp ../icons/*.png "$OUT/assets/www/icons/"

"$BT/aapt2" compile --dir res -o "$OUT/res.zip"
# DEBUG=1 — только для проверки на эмуляторе
"$BT/aapt2" link -o "$OUT/base.apk" -I "$JAR" --manifest AndroidManifest.xml -A "$OUT/assets" \
  --min-sdk-version 24 --target-sdk-version 34 --version-code "$VERSION" --version-name "1.$VERSION" \
  ${DEBUG:+--debug-mode} "$OUT/res.zip"
javac -source 8 -target 8 -nowarn -classpath "$JAR" -d "$OUT/classes" $(find src -name '*.java')
"$BT/d8" --min-api 24 --lib "$JAR" --output "$OUT/dex" $(find "$OUT/classes" -name '*.class')
(cd "$OUT/dex" && zip -q ../base.apk classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/base.apk" "$OUT/aligned.apk"
# тестовый ключ (пароль общеизвестный): для личной установки, не для Google Play
"$BT/apksigner" sign --ks debug.keystore --ks-pass pass:android --key-pass pass:android \
  --out "$OUT/HTMLViewer.apk" "$OUT/aligned.apk"
"$BT/apksigner" verify "$OUT/HTMLViewer.apk"
ls -l "$OUT/HTMLViewer.apk"
