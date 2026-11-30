use std::fs;
use std::io;
use std::path::Path;

/// Writes `bytes` to `path` via a temporary file + rename, so a crash never
/// leaves a half-written settings or history file behind.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, path)
}
