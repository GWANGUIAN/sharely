plugins {
    id("com.android.application")
}

android {
    namespace = "app.sharely.spike.clipboard"
    compileSdk = 37

    defaultConfig {
        applicationId = "app.sharely.spike.clipboard"
        minSdk = 29
        targetSdk = 37
        versionCode = 1
        versionName = "0"
    }
}

dependencies {
    // Only for FileProvider, which hands the camera a place to write.
    implementation("androidx.core:core:1.17.0")
}
