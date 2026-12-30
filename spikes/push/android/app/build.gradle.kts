plugins {
    id("com.android.application")
    id("com.google.gms.google-services")
}

// The plugin only looks in this folder. The file is never committed.
copy {
    from("../../../../apps/android/android/app/google-services.json")
    into(".")
}

android {
    namespace = "app.sharely.spike.push"
    compileSdk = 37

    defaultConfig {
        // The ID that Firebase knows. Uninstall this app before the real one comes.
        applicationId = "app.sharely.android"
        minSdk = 29
        targetSdk = 37
        versionCode = 1
        versionName = "0"
    }
}

dependencies {
    implementation(platform("com.google.firebase:firebase-bom:35.3.0"))
    implementation("com.google.firebase:firebase-messaging")
}
