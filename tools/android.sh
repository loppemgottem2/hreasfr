#!/bin/bash
# Builds the Android app:  tools/android.sh <keystore> <file with its password> <output.apk> [version code] [version name]
# Needs (Ubuntu): aapt apksigner dalvik-exchange libandroid-23-java zipalign, a JDK and python3 with Pillow.
# Android only installs an update over an app signed with the same key, so keep the keystore, and keep it out of the repository.
set -e; KEY=$(realpath "$1"); PASS=$(realpath "$2"); OUT=$(realpath -m "$3"); CODE=${4:-1}; NAME=${5:-3.2}
cd "$(dirname "$0")/.."; A=apps/android; SDK=/usr/lib/android-sdk/platforms/android-23/android.jar; B=$(mktemp -d); trap 'rm -rf "$B"' EXIT; mkdir -p "$B"/{stubs,classes,dex,res,assets/www}
cp -r $A/res/. "$B/res"; python3 - "$B" <<'P'
import sys,os
from PIL import Image
for d,s in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
    p=f'{sys.argv[1]}/res/mipmap-{d}'; os.makedirs(p); Image.open('icons/512.png').resize((s,s),Image.LANCZOS).save(p+'/icon.png'); f=s*9//4; Image.open('icons/maskable.png').convert('RGB').resize((f,f),Image.LANCZOS).save(p+'/front.png')
P
git ls-files | grep -Ev '^(README|tools/|apps/|downloads/|\.)' | cpio -pdm --quiet "$B/assets/www"
javac -nowarn -source 8 -target 8 -bootclasspath $SDK -d "$B/stubs" $(find $A/stubs -name '*.java') 2>&1 | grep -E "error" || true
javac -nowarn -source 8 -target 8 -bootclasspath $SDK -cp "$B/stubs" -d "$B/classes" $(find $A/src -name '*.java') 2>&1 | grep -E "error" -A3 || true
dalvik-exchange --dex --min-sdk-version=24 --output="$B/dex/classes.dex" "$B/classes" 2>&1 | grep -v JAVA_TOOL || true
aapt package -f -M $A/AndroidManifest.xml -S "$B/res" -A "$B/assets" -I $SDK --min-sdk-version 24 --target-sdk-version 34 --version-code "$CODE" --version-name "$NAME" -F "$B/a.apk" "$B/dex"
zipalign -f 4 "$B/a.apk" "$B/b.apk"; apksigner sign --ks "$KEY" --ks-pass "file:$PASS" --min-sdk-version 24 --out "$OUT" "$B/b.apk" 2>&1 | grep -v JAVA_TOOL || true; rm -f "$OUT.idsig"; ls -la "$OUT"
