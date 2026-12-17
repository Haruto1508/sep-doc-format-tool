use std::io::{Cursor, Read, Write};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

// No archive member is written to disk. Bound actual decompressed bytes too,
// since the declared uncompressed length comes from the document itself.
const MAX_ENTRIES: usize = 16_384;
const MAX_BYTES: u64 = 512 * 1024 * 1024;

fn validate(name: &str) -> Result<(), String> {
    if name.is_empty()
        || name.starts_with('/')
        || name.contains(['\0', '\\', ':'])
        || name.split('/').any(|p| matches!(p, "." | ".."))
    {
        return Err("Đường dẫn bên trong DOCX không hợp lệ.".into());
    }
    Ok(())
}

fn error(e: impl std::fmt::Display) -> String {
    format!("Không xử lý được tệp ZIP/DOCX. {e}")
}

pub type Files = std::collections::BTreeMap<String, std::sync::Arc<[u8]>>;
pub fn read(input: &[u8]) -> Result<Files, String> {
    let mut archive = ZipArchive::new(Cursor::new(input)).map_err(error)?;
    if archive.len() > MAX_ENTRIES {
        return Err("Tệp DOCX chứa quá nhiều mục.".into());
    }
    let mut parts = Files::new();
    let mut total = 0;
    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(error)?;
        validate(file.name())?;
        let size = file.size();
        let len = file.name().len();
        if size > MAX_BYTES || total + 8 + len as u64 + size > MAX_BYTES {
            return Err("Tệp DOCX vượt giới hạn 512 MiB sau giải nén.".into());
        }
        total += 8 + len as u64 + size;
        let mut bytes = Vec::new();
        let read = std::io::copy(&mut file.by_ref().take(size + 1), &mut bytes).map_err(error)?;
        if read != size {
            return Err("Kích thước mục trong DOCX không chính xác.".into());
        }
        if parts.insert(file.name().to_owned(), bytes.into()).is_some() {
            return Err("Tệp chứa mục trùng tên.".into());
        }
    }
    Ok(parts)
}
pub fn write(parts: &Files) -> Result<Vec<u8>, String> {
    if parts.len() > MAX_ENTRIES
        || parts
            .iter()
            .map(|(k, v)| 8 + k.len() as u64 + v.len() as u64)
            .sum::<u64>()
            > MAX_BYTES
    {
        return Err("Tệp DOCX quá lớn.".into());
    }
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    for (name, data) in parts {
        validate(name)?;
        let options = SimpleFileOptions::default();
        if name.ends_with('/') && data.is_empty() {
            archive.add_directory(name, options).map_err(error)?;
        } else {
            archive.start_file(name, options).map_err(error)?;
            archive.write_all(data).map_err(error)?;
        }
    }
    Ok(archive.finish().map_err(error)?.into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_binary_and_utf8() {
        let mut parts = Files::new();
        parts.insert("a.xml".into(), vec![0, 254, 255].into());
        assert_eq!(read(&write(&parts).unwrap()).unwrap(), parts);
    }
    #[test]
    fn rejects_broken_input_and_unsafe_paths() {
        assert!(read(b"invalid zip").is_err());
        assert!(validate("../x").is_err());
        assert!(validate("word/../media").is_err())
    }
}
