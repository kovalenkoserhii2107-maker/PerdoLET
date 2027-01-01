plugins {
    kotlin("multiplatform") version "2.5.0"
    kotlin("plugin.compose") version "2.5.0"
    kotlin("plugin.serialization") version "2.5.0"
    id("org.jetbrains.compose") version "1.13.0"
}

// The same version number as the Android app.
val android = file("../app/build.gradle.kts").readText()
val versionName = Regex("""versionName = "([\d.]+)"""").find(android)!!.groupValues[1]
val versionCode = Regex("""versionCode = (\d+)""").find(android)!!.groupValues[1]
val writeVersion by tasks.registering {
    val out = layout.buildDirectory.dir("version")
    val text = "package app.perdolet.ui\n\nconst val APP_VERSION = \"$versionName\"\nconst val APP_VERSION_CODE = $versionCode\n"
    inputs.property("text", text)
    outputs.dir(out)
    doLast { out.get().file("Version.kt").asFile.writeText(text) }
}

kotlin {
    @OptIn(org.jetbrains.kotlin.gradle.ExperimentalWasmDsl::class)
    wasmJs {
        outputModuleName.set("perdolet")
        browser { commonWebpackConfig { outputFileName = "perdolet.js" } }
        binaries.executable()
    }
    sourceSets.wasmJsMain {
        // Screens, logic and car knowledge come from the Android project unchanged.
        kotlin.srcDirs("../shared", "../core/src/main/kotlin", writeVersion)
        resources.srcDirs("../core/src/main/resources", "../art/res/drawable-nodpi")
        dependencies {
            implementation("org.jetbrains.compose.foundation:foundation:1.13.0")
            implementation("org.jetbrains.compose.material3:material3:1.13.0")
            implementation("org.jetbrains.compose.ui:ui:1.13.0")
            implementation("org.jetbrains.androidx.lifecycle:lifecycle-runtime-compose:2.11.0")
            implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
            implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
        }
    }
}
