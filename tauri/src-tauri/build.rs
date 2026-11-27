fn main() {
    // the Node found when building (see tauri/package.json) is baked in for the price helper
    println!("cargo:rerun-if-env-changed=JARVIS_NODE");
    tauri_build::build()
}
