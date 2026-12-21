#!/bin/bash
# Abre o app num Android simulado e fotografa. Aqui a confirmação do site é dispensada: só o app da loja tem a assinatura certa.
set -ex
P=io.github.hjmf6747.uaitch
adb shell 'echo "_ --disable-fre --no-first-run --no-default-browser-check --disable-digital-asset-link-verification-for-url=https://hjmf6747.github.io" > /data/local/tmp/chrome-command-line'
adb shell am set-debug-app --persistent com.android.chrome
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
adb shell pm grant $P android.permission.POST_NOTIFICATIONS || true
mkdir -p fotos
adb logcat -c
adb shell am start -W -n $P/com.google.androidbrowserhelper.trusted.LauncherActivity
sleep 25
adb exec-out screencap -p > fotos/abre.png
adb shell am start -W -a android.intent.action.VIEW -d 'https://hjmf6747.github.io/uaitch/?ir=novo' -n $P/com.google.androidbrowserhelper.trusted.LauncherActivity
sleep 12
adb exec-out screencap -p > fotos/atalho.png
adb shell dumpsys activity activities | grep -E 'topResumedActivity|mResumedActivity' | tee fotos/tela.txt
adb shell pm get-app-links $P | tee -a fotos/tela.txt
if adb logcat -d | grep -A15 "FATAL EXCEPTION" | tee fotos/quebras.txt | grep -q "$P"; then exit 1; fi
