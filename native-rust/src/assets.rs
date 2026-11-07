use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::{
    io::Read,
    path::{Component, Path},
};
#[derive(Deserialize)]
struct Manifest {
    files: Vec<Entry>,
}
#[derive(Deserialize)]
struct Entry {
    path: String,
    size: u64,
    sha256: String,
}
pub fn verify(root: &Path) -> Result<()> {
    let bytes = std::fs::read(root.join("manifest.json"))
        .context("Native asset manifest is missing. Run the installer again.")?;
    ensure!(
        bytes.len() <= 2 * 1024 * 1024,
        "Native asset manifest is too large."
    );
    let manifest: Manifest = serde_json::from_slice(&bytes)?;
    ensure!(
        !manifest.files.is_empty() && manifest.files.len() <= 4096,
        "Invalid native asset manifest."
    );
    let mut total = 0u64;
    for entry in manifest.files {
        ensure!(
            !entry.path.is_empty()
                && !entry.path.contains('\\')
                && Path::new(&entry.path)
                    .components()
                    .all(|c| matches!(c, Component::Normal(_))),
            "Invalid native asset path."
        );
        total = total
            .checked_add(entry.size)
            .context("Invalid asset size.")?;
        ensure!(
            entry.size <= 64 * 1024 * 1024 && total <= 512 * 1024 * 1024,
            "Native assets are too large."
        );
        let path = root.join(&entry.path);
        let mut file = std::fs::File::open(&path)
            .with_context(|| format!("Missing asset: {}. Run the installer again.", entry.path))?;
        ensure!(
            file.metadata()?.len() == entry.size,
            "Asset size mismatch: {}. Run the installer again.",
            entry.path
        );
        let mut hash = Sha256::new();
        let mut buffer = [0u8; 32768];
        loop {
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hash.update(&buffer[..n]);
        }
        ensure!(
            format!("{:x}", hash.finalize()) == entry.sha256,
            "Asset checksum mismatch: {}. Run the installer again.",
            entry.path
        );
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn incomplete_or_changed_asset_packs_fail_before_launch() {
        let root = std::env::temp_dir().join(format!("epik-assets-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("map.json"), b"map").unwrap();
        let hash = format!("{:x}", Sha256::digest(b"map"));
        let manifest = serde_json::json!({"files":[{"path":"map.json","size":3,"sha256":hash}]});
        std::fs::write(root.join("manifest.json"), manifest.to_string()).unwrap();
        assert!(verify(&root).is_ok());
        std::fs::write(root.join("map.json"), b"bad").unwrap();
        assert!(verify(&root).is_err());
        std::fs::remove_dir_all(root).unwrap();
    }
}
