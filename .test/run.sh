mkdir -p .test/out
adb install -r android/out/HTMLViewer.apk
adb logcat -G 16M
adb logcat -c
NODE_PATH=/tmp/t/node_modules timeout 1200 node .test/android.js > .test/out/log.txt 2>&1
code=$?
adb logcat -d | grep -E "AndroidRuntime|FATAL|lowmemorykiller|ActivityManager: (Kill|Process|ANR)|am_kill|am_proc_died|libc    :|htmlviewer.*(died|Kill)" | tail -300 > .test/out/logcat.txt
cat .test/out/log.txt
exit $code
