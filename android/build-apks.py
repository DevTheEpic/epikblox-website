"""Build both editions with Android SDK build-tools 35 and a Java 17 runtime."""
from pathlib import Path
import os
import shutil
import subprocess
import zipfile

root = Path(__file__).resolve().parent
build = root / 'build'
sdk = Path(os.environ['EPIK_ANDROID_BUILD_TOOLS']).resolve()
platform = Path(os.environ['EPIK_ANDROID_JAR']).resolve()
signing_key = Path(os.environ['EPIK_SIGNING_KEY']).resolve()
signing_cert = Path(os.environ['EPIK_SIGNING_CERT']).resolve()
output = Path(os.environ.get('EPIK_APK_OUTPUT', str(build / 'outputs'))).resolve()
output.mkdir(parents=True, exist_ok=True)

def run(*args):
    subprocess.run([str(arg) for arg in args], check=True)

classes = build / 'classes'
classes.mkdir(parents=True, exist_ok=True)
run('java', 'com.sun.tools.javac.Main', '-source', '8', '-target', '8', '-classpath', platform,
    '-d', classes, root / 'MainActivity.java')
dex = build / 'dex'
dex.mkdir(exist_ok=True)
run(sdk / 'd8', '--release', '--min-api', '28', '--lib', platform, '--output', dex, *sorted(classes.rglob('*.class')))

for edition in os.environ.get('EPIK_ANDROID_EDITIONS', 'online,offline').split(','):
    edition_root = build / edition
    if edition_root.exists():
        shutil.rmtree(edition_root)
    resources = edition_root / 'res'
    (resources / 'drawable').mkdir(parents=True)
    (resources / 'values').mkdir()
    (resources / 'values' / 'styles.xml').write_text('''<resources><style name="AppTheme" parent="android:style/Theme.Material.Light.NoActionBar"><item name="android:fontFamily">sans</item><item name="android:colorAccent">#3067a4</item><item name="android:windowLightStatusBar">false</item><item name="android:windowActionModeOverlay">true</item><item name="android:windowBackground">#a7c9e5</item></style></resources>''')
    # Vector resource keeps the launcher icon sharp at all Android densities.
    (resources / 'drawable' / 'app_icon.xml').write_text('''<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108"><path android:fillColor="'''+('#3067a4' if edition == 'online' else '#4c7727')+'''" android:pathData="M0,0h108v108h-108z"/><path android:fillColor="#c4281c" android:pathData="M19,19h70v70h-70z"/><path android:fillColor="#ffffff" android:pathData="M33,29h44v11h-31v9h26v11h-26v10h31v11h-44z"/></vector>''')
    permission = '<uses-permission android:name="android.permission.INTERNET"/>' if edition == 'online' else ''
    manifest = edition_root / 'AndroidManifest.xml'
    manifest.write_text(f'''<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="com.epikblox.android.{edition}" android:versionCode="2" android:versionName="1.1">
<uses-sdk android:minSdkVersion="28" android:targetSdkVersion="34"/>{permission}
<uses-feature android:glEsVersion="0x00030000" android:required="true"/>
<uses-feature android:name="android.hardware.touchscreen" android:required="false"/>
<application android:label="Epikblox" android:icon="@drawable/app_icon" android:theme="@style/AppTheme" android:hardwareAccelerated="true" android:allowBackup="false" android:usesCleartextTraffic="false" android:supportsRtl="true" android:debuggable="false">
<activity android:name="com.epikblox.android.MainActivity" android:exported="true" android:screenOrientation="user" android:configChanges="orientation|screenSize|smallestScreenSize|screenLayout|keyboard|keyboardHidden|uiMode|density" android:windowSoftInputMode="adjustResize">
<intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
</activity></application></manifest>''')
    compiled = edition_root / 'resources.zip'
    run(sdk / 'aapt2', 'compile', '--dir', resources, '-o', compiled)
    unsigned = edition_root / 'unsigned.apk'
    arguments = [sdk / 'aapt2', 'link', '-o', unsigned, '-I', platform, '--manifest', manifest, '--min-sdk-version', '28', '--target-sdk-version', '34']
    if edition == 'offline':
        arguments.extend(['-A', build / 'offline-assets'])
    arguments.append(compiled)
    run(*arguments)
    with zipfile.ZipFile(unsigned, 'a', zipfile.ZIP_DEFLATED) as archive:
        for file in dex.glob('*.dex'):
            archive.write(file, file.name)
    aligned = edition_root / 'aligned.apk'
    run(sdk / 'zipalign', '-f', '-P', '16', '4', unsigned, aligned)
    apk = output / f'EpikBlox-{edition.title()}.apk'
    run(sdk / 'apksigner', 'sign', '--key', signing_key, '--cert', signing_cert, '--v1-signing-enabled', 'true', '--v2-signing-enabled', 'true', '--v3-signing-enabled', 'true', '--v4-signing-enabled', 'false', '--out', apk, aligned)
    run(sdk / 'apksigner', 'verify', '--verbose', apk)
    run(sdk / 'zipalign', '-c', '-P', '16', '4', apk)
    print(f'{apk.name}: {apk.stat().st_size:,} bytes')
