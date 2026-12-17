//! Same binary protocol as process_docx, for integration tests without a WebView.
use std::io::{self, Read, Write};

fn main() -> io::Result<()> {
    let mut bytes = Vec::new();
    io::stdin().read_to_end(&mut bytes)?;
    let job = std::env::args().nth(1).unwrap_or_default();
    match docformat_engine::process(&job, &bytes) {
        Ok(data) => io::stdout().write_all(&data),
        Err(msg) => {
            eprintln!("{msg}");
            std::process::exit(1)
        }
    }
}
