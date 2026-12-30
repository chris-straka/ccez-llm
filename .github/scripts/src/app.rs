use super::{Path, PathBuf, Result, gh};
pub const DESKTOP: &str = "desktop";
pub fn apk(_tag: &str, _out: &Path) -> Result<PathBuf> {
    Ok("bundles/CcezLLM-android-arm64.apk".into())
}
pub fn draft(tag: &str) -> Result<()> {
    gh(&[
        "create",
        tag,
        "--draft",
        "--verify-tag",
        "--title",
        &format!("LLM {tag}"),
    ])?;
    Ok(())
}
// Match by artifact directory as well as suffix. Both Mac tarballs have the same name.
type Bundle = (
    &'static str,
    &'static str,
    &'static str,
    &'static [&'static str],
);
pub const BUNDLES: &[Bundle] = &[
    (
        "bundles/bundle-macos-aarch64",
        "_aarch64.dmg",
        "CcezLLM-macos-apple-silicon.dmg",
        &[],
    ),
    (
        "bundles/bundle-macos-x86_64",
        "_x64.dmg",
        "CcezLLM-macos-intel.dmg",
        &[],
    ),
    (
        "bundles/bundle-macos-aarch64",
        "LLM.app.tar.gz",
        "CcezLLM-macos-apple-silicon.app.tar.gz",
        &["darwin-aarch64", "darwin-aarch64-app"],
    ),
    (
        "bundles/bundle-macos-x86_64",
        "LLM.app.tar.gz",
        "CcezLLM-macos-intel.app.tar.gz",
        &["darwin-x86_64", "darwin-x86_64-app"],
    ),
    (
        "bundles/bundle-windows-x64",
        "-setup.exe",
        "CcezLLM-windows-x64-setup.exe",
        &["windows-x86_64", "windows-x86_64-nsis"],
    ),
    (
        "bundles/bundle-windows-arm64",
        "-setup.exe",
        "CcezLLM-windows-arm64-setup.exe",
        &["windows-aarch64", "windows-aarch64-nsis"],
    ),
    (
        "bundles/bundle-linux-x64",
        ".AppImage",
        "CcezLLM-linux-x64.AppImage",
        &["linux-x86_64", "linux-x86_64-appimage"],
    ),
    (
        "bundles/bundle-linux-x64",
        ".deb",
        "CcezLLM-linux-x64.deb",
        &["linux-x86_64-deb"],
    ),
];
