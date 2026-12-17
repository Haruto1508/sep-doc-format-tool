use std::{
    io::{self, Write},
    path::Path,
};
// Write in the destination directory so a failed export cannot truncate
// a previously saved document or a working configuration.
pub(crate) fn replace(path: &Path, data: &[u8]) -> io::Result<()> {
    let parent = path.parent().ok_or(io::ErrorKind::InvalidInput)?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(data)?;
    file.as_file().sync_all()?;
    file.persist(path)?;
    Ok(())
}
