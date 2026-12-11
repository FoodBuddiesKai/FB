# 饭搭子 Android

Kotlin + Jetpack Compose app using the same Cloudflare backend as the iPhone app.

- Download (always the latest build): https://github.com/FoodBuddiesKai/FB/releases/download/android-latest/FoodBudies.apk
- Every push that changes `android/` builds a signed APK in GitHub Actions (`.github/workflows/android.yml`)
  and replaces the file in the `android-latest` release. Actions → "Android APK" → "Run workflow" rebuilds by hand.
- Repository secrets: `FB_KEYSTORE_BASE64` (base64 of the PKCS12 signing key), `FB_KEYSTORE_PASSWORD`.
  Repository variable: `FB_GOOGLE_WEB_CLIENT_ID` (Google OAuth Web client ID; empty = Google sign-in off).
- The signing key is kept only by the owner (folder "FoodBudies-签名密钥" on their Mac). Losing it means
  users must uninstall before installing a new version.
- Local build: `ANDROID_HOME=… ./gradlew assembleDebug` (needs Android platform 37.2, JDK 17+).
