fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=icons/app.ico");
        winresource::WindowsResource::new()
            .set_icon("icons/app.ico")
            .compile()
            .expect("Windows resources");
    }
}
