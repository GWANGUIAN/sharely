fn main() {
    // Listed, so that a window can only call what its capability names.
    let commands = tauri_build::AppManifest::new().commands(&[
        "data",
        "system",
        "overlay_state",
        "overlay_layout",
        "overlay_action",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("the Tauri configuration is valid");
}
