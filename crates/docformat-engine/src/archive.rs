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

// Binary frames shared with zip.js: two little-endian u32 lengths,
// then the UTF-8 entry name and the unmodified payload.
pub fn unpack(input: &[u8]) -> Result<Vec<u8>, String> {
    let mut archive = ZipArchive::new(Cursor::new(input)).map_err(error)?;
    if archive.len() > MAX_ENTRIES {
        return Err("Tệp DOCX chứa quá nhiều mục.".into());
    }
    let mut bytes = Vec::new();
    for i in 0..archive.len() {
        let mut file = archive.by_index(i).map_err(error)?;
        validate(file.name())?;
        let size = file.size();
        let len = file.name().len();
        if size > MAX_BYTES || bytes.len() as u64 + 8 + len as u64 + size > MAX_BYTES {
            return Err("Tệp DOCX vượt giới hạn 512 MiB sau giải nén.".into());
        }
        bytes.extend((len as u32).to_le_bytes());
        bytes.extend((size as u32).to_le_bytes());
        bytes.extend(file.name().as_bytes());
        let read = std::io::copy(&mut file.by_ref().take(size + 1), &mut bytes).map_err(error)?;
        if read != size {
            return Err("Kích thước mục trong DOCX không chính xác.".into());
        }
    }
    Ok(bytes)
}

fn take<'a>(input: &mut &'a [u8], count: usize) -> Result<&'a [u8], String> {
    let (field, rest) = input
        .split_at_checked(count)
        .ok_or("Dữ liệu DOCX bị thiếu.")?;
    *input = rest;
    Ok(field)
}

pub fn pack(mut input: &[u8]) -> Result<Vec<u8>, String> {
    if input.len() as u64 > MAX_BYTES {
        return Err("Tệp DOCX vượt giới hạn 512 MiB.".into());
    }
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    let mut count = 0;
    while !input.is_empty() {
        count += 1;
        if count > MAX_ENTRIES {
            return Err("Tệp DOCX chứa quá nhiều mục.".into());
        }
        let header = take(&mut input, 8)?;
        let n = u32::from_le_bytes(header[..4].try_into().unwrap()) as usize;
        let size = u32::from_le_bytes(header[4..].try_into().unwrap()) as usize;
        let name = std::str::from_utf8(take(&mut input, n)?).map_err(error)?;
        validate(name)?;
        let data = take(&mut input, size)?;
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
        let frame = b"\x05\0\0\0\x03\0\0\0a.xml\x00\xfe\xff";
        assert_eq!(unpack(&pack(frame).unwrap()).unwrap(), frame);
    }

    #[test]
    fn rejects_broken_input_and_unsafe_paths() {
        assert!(unpack(b"invalid zip").is_err());
        assert!(pack(b"\x03\0\0\0\x02\0\0\0a.b!").is_err());
        assert!(pack(b"\x04\0\0\0\0\0\0\0../x").is_err());
    }
}
