fn main() {
    const COMMANDS: &[&str] = &[
        "app_info", "flow_send", "flow_put_shelf", "flow_shelf", "flow_take", "flow_get", "flow_convert",
        "open_app", "pro_status", "pro_set_token", "store_get", "store_set", "doc_get", "doc_put", "doc_list", "notify", "badge",
    ];
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)))
        .expect("tauri build");
}
