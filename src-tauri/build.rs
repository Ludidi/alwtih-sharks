fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/drive.m");
        println!("cargo:rerun-if-changed=src/drive-ui.h");
        println!("cargo:rerun-if-changed=src/drive-grants.h");
        println!("cargo:rerun-if-changed=src/drive-apps.h");
        println!("cargo:rerun-if-changed=src/drive-mouse.h");
        println!("cargo:rerun-if-changed=src/drive-keyboard.h");
        println!("cargo:rerun-if-changed=src/drive-bar.h");
        println!("cargo:rerun-if-changed=src/drive-stream.h");
        println!("cargo:rustc-link-lib=framework=CoreVideo");
        println!("cargo:rustc-link-lib=framework=CoreMedia");
        cc::Build::new()
            .file("src/drive.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("sharks_drive");
        println!("cargo:rustc-link-lib=framework=ApplicationServices");
        println!("cargo:rustc-link-lib=framework=AVFoundation");
        println!("cargo:rustc-link-lib=framework=ScreenCaptureKit");
    }
    println!("cargo:rerun-if-changed=capabilities");
    println!("cargo:rerun-if-changed=Info.plist");
    // The hasgard-testing capability is compiled only with that feature, so release builds never grant it.
    let pattern = if std::env::var_os("CARGO_FEATURE_HASGARD_TESTING").is_some() {
        "./capabilities/**/*.json"
    } else {
        "./capabilities/*.json"
    };
    tauri_build::try_build(tauri_build::Attributes::new().capabilities_path_pattern(pattern))
        .expect("failed to build Tauri capabilities");
}
