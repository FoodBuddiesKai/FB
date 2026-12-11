import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// Release signing comes from environment variables (GitHub Actions secrets) or keystore.properties,
// never from the repository.
val signing = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use { load(it) }
}
fun signingValue(key: String, env: String): String? = System.getenv(env) ?: signing.getProperty(key)

android {
    namespace = "com.foodbudies.app"
    compileSdk { version = release(37) { minorApiLevel = 2 } }

    defaultConfig {
        applicationId = "com.foodbudies.app"
        minSdk = 26
        targetSdk = 36
        versionCode = (System.getenv("FB_VERSION_CODE") ?: "1").toInt()
        versionName = System.getenv("FB_VERSION_NAME") ?: "1.0.0"
        buildConfigField("String", "API_BASE_URL", "\"${System.getenv("FB_API_BASE_URL") ?: "https://foodbudies-api.foodbudies-api.workers.dev"}\"")
        // Google OAuth *Web* client ID (the same value as the backend's GOOGLE_CLIENT_IDS). Empty = Google sign-in off.
        buildConfigField("String", "GOOGLE_WEB_CLIENT_ID", "\"${System.getenv("FB_GOOGLE_WEB_CLIENT_ID") ?: signing.getProperty("googleWebClientId") ?: ""}\"")
    }

    signingConfigs {
        create("release") {
            val path = signingValue("storeFile", "FB_KEYSTORE_PATH")
            if (path != null) {
                storeFile = file(path)
                storePassword = signingValue("storePassword", "FB_KEYSTORE_PASSWORD")
                keyAlias = signingValue("keyAlias", "FB_KEY_ALIAS")
                keyPassword = signingValue("keyPassword", "FB_KEY_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            val release = signingConfigs.getByName("release")
            signingConfig = if (release.storeFile != null) release else signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2026.12.00")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.compose.ui:ui-tooling-preview")
    debugImplementation("androidx.compose.ui:ui-tooling")
    implementation("androidx.activity:activity-compose:1.13.0")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.11.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.11.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("io.coil-kt.coil3:coil-compose:3.7.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.7.0")
    implementation("com.squareup.okhttp3:okhttp:5.3.2")
    implementation("com.stripe:stripe-android:24.1.0")
    implementation("androidx.credentials:credentials:1.6.0")
    implementation("androidx.credentials:credentials-play-services-auth:1.6.0")
    implementation("com.google.android.libraries.identity.googleid:googleid:1.2.1")
    implementation("androidx.browser:browser:1.10.0")

    testImplementation("junit:junit:4.13.2")
}
