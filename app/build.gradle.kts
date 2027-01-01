plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.ksp)
}

android {
    namespace = "app.perdolet"
    // Screens and logic shared with the web version.
    sourceSets["main"].kotlin.srcDir("../shared")
    sourceSets["main"].res.srcDir("../art/res")
    compileSdk = 35
    defaultConfig {
        applicationId = "app.perdolet"
        minSdk = 29
        targetSdk = 35
        versionCode = 4 // major * 10000 + minor * 100 + patch
        versionName = "0.0.4"
        buildConfigField("String", "SERVER_URL", "\"https://perdolet.kovalenkoserhii2107.workers.dev\"")
        androidResources.localeFilters += listOf("ru", "uk", "en")
    }
    // The signing key never goes into the repository. Without it a release build is simply unsigned.
    val keystore = System.getenv("PERDOLET_KEYSTORE")
    signingConfigs {
        if (keystore != null) create("release") {
            storeFile = file(keystore)
            storePassword = System.getenv("PERDOLET_KEYSTORE_PASSWORD")
            keyAlias = "perdolet"
            keyPassword = System.getenv("PERDOLET_KEYSTORE_PASSWORD")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    buildFeatures { compose = true; buildConfig = true }
    testOptions.unitTests {
        isIncludeAndroidResources = true
        all {
            it.maxHeapSize = "3g"
            it.maxParallelForks = 2
            it.systemProperty("robolectric.dependency.repo.url", "https://maven-central.storage-download.googleapis.com/maven2")
            it.systemProperty("robolectric.dependency.repo.id", "mirror")
            // Otherwise Gradle would hand back an old result without talking to the server.
            if (System.getenv("SERVER") != null) { it.outputs.upToDateWhen { false }; it.outputs.cacheIf { false } }
            it.systemProperty("shots", System.getenv("SHOTS") ?: "")
        }
    }
    packaging.resources.excludes += "/META-INF/{AL2.0,LGPL2.1}"
}
kotlin { compilerOptions.jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }

dependencies {
    implementation(project(":core"))
    implementation(libs.coroutines.android)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.activity.compose)
    implementation(libs.core.ktx)
    implementation(libs.lifecycle.compose)
    implementation(libs.work.runtime)
    implementation(libs.room.runtime)
    implementation(libs.room.ktx)
    ksp(libs.room.compiler)
    testImplementation(platform(libs.compose.bom))
    testImplementation(libs.junit)
    testImplementation(libs.coroutines.test)
    testImplementation(libs.robolectric)
    testImplementation(libs.compose.test.junit4)
    debugImplementation(libs.compose.test.manifest)
}
