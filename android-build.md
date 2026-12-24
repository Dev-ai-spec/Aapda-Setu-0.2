# Building the Free Android APK for Aapada Setu

This web app is already installable as a **Progressive Web App (PWA)** on Android, iOS, and desktop browsers with zero cost and zero login. When you also want a standalone signed `.apk` file hosted at `/downloads/aapada-setu.apk`, use either of the two free packaging options below.

---

## Option 1: Capacitor (Recommended for Offline Bundled Assets & Native GPS)

### Prerequisites
- Node.js 20+
- Android Studio (with SDK 34+ and JDK 17)

### Steps
```bash
# 1. Build the production web bundle
npm run build

# 2. Install Capacitor dependencies
npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/geolocation

# 3. Initialize Capacitor (one time)
npx cap init "Aapada Setu" "in.bharatdrishti.app" --web-dir dist

# 4. Add Android platform
npx cap add android

# 5. Copy web bundle into Android shell
npx cap sync android

# 6. Open Android Studio to sign and export APK
npx cap open android
```

### Generate Signed Release APK in Android Studio
1. Select **Build → Generate Signed Bundle / APK → APK**.
2. Create or choose your release keystore (`.jks`) and keep a safe backup.
3. Choose **release** build variant and export.
4. Copy the APK to `public/downloads/aapada-setu.apk` and record its SHA-256 hash:
   ```bash
   sha256sum public/downloads/aapada-setu.apk
   ```
5. Update the checksum and file size inside `src/components/InstallModal.tsx`.

---

## Option 2: PWABuilder / Trusted Web Activity (Fastest Zero-Setup APK)

1. Deploy this app over HTTPS (must serve `/manifest.json`, `/service-worker.js`, and `/icons/*`).
2. Visit [https://www.pwabuilder.com/](https://www.pwabuilder.com/) and enter your deployed HTTPS URL.
3. Confirm the PWA report passes with **Installable** status.
4. Select **Package for Stores → Android → Generate Package** (free).
5. Download the generated `.apk` and `.aab`, copy the `.apk` into `public/downloads/aapada-setu.apk`, and update the SHA-256 checksum inside `src/components/InstallModal.tsx`.

---

## Permissions Included
- `ACCESS_FINE_LOCATION` / `ACCESS_COARSE_LOCATION` — one-tap GPS auto-fill for SOS requests.
- `INTERNET` / `ACCESS_NETWORK_STATE` — sync queued offline SOS alerts automatically when signal returns.
