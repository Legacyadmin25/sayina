# Sayina Hybrid App Store Launch Guide (Capacitor)

Sayina uses **Capacitor** to wrap the production Next.js web app (`sayina-web/`) as native **Android** and **iOS** apps from one shared codebase.

## 1. Install Capacitor & Recommended Native Plugins
Run inside `sayina-web/`:

```bash
npm install --legacy-peer-deps @capacitor/core @capacitor/cli @capacitor/android @capacitor/ios @capacitor/status-bar @capacitor/splash-screen @capacitor/push-notifications @capacitor/camera @capacitor/share
```

Optional biometric unlock plugin (recommended to differentiate from a thin web wrapper for Apple App Store Guideline 4.2):
```bash
npm install --legacy-peer-deps @capgo/capacitor-native-biometric
```

## 2. Add Native Projects
```bash
npx cap add android
npx cap add ios
npx cap sync
```

## 3. Store Billing Compliance
`sayina-web/src/lib/capacitor.ts` exposes `isNativeApp()`. Inside the native Android/iOS app, **PayFast checkout buttons are automatically hidden** and users see a notice to manage subscriptions and SMS top-ups at `sayina.co.za` — keeping Sayina compliant with **Apple App Store Guideline 3.1.1** and **Google Play Payments Policy**.

Account deletion is already built in at **Account Settings → Delete My Account** (`DELETE /api/v1/users/account`).

## 4. Deep Links (Universal Links / App Links)
Host these two static files inside `sayina-web/public/.well-known/`:
- `assetlinks.json` (Android App Links with your Google Play signing SHA-256 fingerprint for `za.co.sayina.app`)
- `apple-app-site-association` (iOS Universal Links for `<TEAM_ID>.za.co.sayina.app`)

## 5. Build & Submit
- **Android (Google Play)**: `npx cap open android` → Android Studio → *Build → Generate Signed Bundle / APK* → upload `.aab` to Google Play Console (target latest API level).
- **iOS (App Store)**: On macOS with Xcode: `npx cap open ios` → set Signing Team, configure `NSFaceIDUsageDescription` / `NSCameraUsageDescription` / `PrivacyInfo.xcprivacy` → *Product → Archive* → upload to App Store Connect.
