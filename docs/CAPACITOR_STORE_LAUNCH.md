# Sayina Hybrid App Store Launch Guide (Capacitor 7)

Sayina uses **Capacitor 7** inside `sayina-web/` to wrap the production web app (`https://sayina.co.za`) as native **Android** and **iOS** apps (`za.co.sayina.app`) with shared code, dark `#141414` status bar/splash screens, Android back-button support, and signing-link deep linking.

---

## 1. Build Android APK & AAB in the Cloud (No Android Studio Needed!)

The workflow [build-mobile.yml](../.github/workflows/build-mobile.yml) builds your Android app directly on GitHub Actions:

1. Open **https://github.com/Legacyadmin25/sayina/actions**
2. Select **Build Sayina Mobile Apps** → click **Run workflow**
3. Choose branch `feature/mobile-polish` (or `main`) and target `android` (or `all` to also verify iOS compilation on macOS)
4. Download:
   - **`sayina-android-apk`** (`Sayina.apk`, signed release APK) — install directly on any Android phone for testing
   - **`sayina-android-release-aab`** (`app-release.aab`) — upload bundle for Google Play Console

---

## 2. Signing for Google Play Console ($25 once-off)

Create a release keystore once (on any machine with Java installed):

```bash
keytool -genkey -v -keystore sayina-release.keystore -alias sayina -keyalg RSA -keysize 2048 -validity 10000
```

Base64-encode it and add these 4 repository secrets in **GitHub → Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64` — Base64 content of `sayina-release.keystore`
- `ANDROID_KEYSTORE_PASSWORD` — keystore password
- `ANDROID_KEY_ALIAS` — e.g. `sayina`
- `ANDROID_KEY_PASSWORD` — key password

Once set, `build-mobile.yml` automatically signs `app-release.aab` ready for Google Play upload!

---

## 3. Publishing to Apple App Store ($99/year)

1. Run **Build Sayina Mobile Apps** with target `ios` to confirm clean Xcode compilation on macOS.
2. For signed TestFlight / App Store archives, open `sayina-web/ios/App/App.xcworkspace` in Xcode on a Mac (or configure macOS signing certificates + Fastlane/Codemagic).
3. `NSCameraUsageDescription` and `NSPhotoLibraryUsageDescription` are already configured in `sayina-web/ios/App/App/Info.plist`.
4. Confirm Apple Signing Team, add `PrivacyInfo.xcprivacy` if prompted, then **Product → Archive** → upload to App Store Connect.

---

## 4. Store Billing Compliance & Account Deletion

- `sayina-web/src/lib/capacitor.ts` exposes `isNativeApp()`. Inside the native Android/iOS app, **PayFast checkout buttons are automatically hidden** and users are directed to manage subscriptions and SMS top-ups at `sayina.co.za` — keeping Sayina compliant with **Apple App Store Guideline 3.1.1** and **Google Play Payments Policy**.
- In-app account deletion is built in at **Account Settings → Delete My Account** (`DELETE /api/v1/users/account`).

---

## 5. Regenerating Icons & Splash Screens

Whenever `sayina-web/public/sayina-logo.png` changes, refresh `sayina-web/resources/` (`icon.png` 1024×1024, `splash.png` & `splash-dark.png` 2732×2732) and run inside `sayina-web/`:

```bash
npm run cap:assets
npm run cap:sync
```

---

## 6. Deep Links (Universal Links / App Links)

Host these two static files inside `sayina-web/public/.well-known/` before final store submission:
- `assetlinks.json` (Android App Links with your Google Play signing SHA-256 fingerprint for `za.co.sayina.app`)
- `apple-app-site-association` (iOS Universal Links for `<TEAM_ID>.za.co.sayina.app`)
