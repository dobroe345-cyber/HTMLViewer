mkdir -p .test/out
adb install -r android/out/HTMLViewer.apk
NODE_PATH=/tmp/t/node_modules timeout 900 node .test/android.js > .test/out/log.txt 2>&1
code=$?
adb logcat -d | grep -E "AndroidRuntime|chromium|htmlviewer" | tail -150 > .test/out/logcat.txt
cat .test/out/log.txt
exit $code
