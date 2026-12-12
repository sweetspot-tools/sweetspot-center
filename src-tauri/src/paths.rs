use crate::catalog::{Format, Platform};
use std::path::{Path, PathBuf};

/// Where a format is installed for the current user, so no admin rights are needed.
pub fn plugin_dir(platform: Platform, format: Format, home: &Path) -> PathBuf {
    match (platform, format) {
        (Platform::Linux, Format::Vst3) => home.join(".vst3"),
        (Platform::Linux, Format::Clap) => home.join(".clap"),
        (Platform::Linux, Format::Standalone) => home.join(".local/bin"),
        (Platform::Macos, Format::Vst3) => home.join("Library/Audio/Plug-Ins/VST3"),
        (Platform::Macos, Format::Clap) => home.join("Library/Audio/Plug-Ins/CLAP"),
        (Platform::Macos, Format::Standalone) => home.join("Applications"),
        (Platform::Windows, Format::Vst3) => home.join("AppData/Local/Programs/Common/VST3"),
        (Platform::Windows, Format::Clap) => home.join("AppData/Local/Programs/Common/CLAP"),
        (Platform::Windows, Format::Standalone) => home.join("AppData/Local/Programs/sweetspot"),
    }
}

pub fn current_platform() -> Platform {
    if cfg!(target_os = "windows") {
        Platform::Windows
    } else if cfg!(target_os = "macos") {
        Platform::Macos
    } else {
        Platform::Linux
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home() -> PathBuf {
        PathBuf::from("/h")
    }

    #[test]
    fn linux_folders() {
        assert_eq!(plugin_dir(Platform::Linux, Format::Vst3, &home()), PathBuf::from("/h/.vst3"));
        assert_eq!(plugin_dir(Platform::Linux, Format::Clap, &home()), PathBuf::from("/h/.clap"));
        assert_eq!(plugin_dir(Platform::Linux, Format::Standalone, &home()), PathBuf::from("/h/.local/bin"));
    }

    #[test]
    fn macos_folders() {
        assert_eq!(
            plugin_dir(Platform::Macos, Format::Vst3, &home()),
            PathBuf::from("/h/Library/Audio/Plug-Ins/VST3")
        );
        assert_eq!(
            plugin_dir(Platform::Macos, Format::Clap, &home()),
            PathBuf::from("/h/Library/Audio/Plug-Ins/CLAP")
        );
        assert_eq!(plugin_dir(Platform::Macos, Format::Standalone, &home()), PathBuf::from("/h/Applications"));
    }

    #[test]
    fn windows_per_user_folders() {
        assert_eq!(
            plugin_dir(Platform::Windows, Format::Vst3, &home()),
            PathBuf::from("/h/AppData/Local/Programs/Common/VST3")
        );
        assert_eq!(
            plugin_dir(Platform::Windows, Format::Clap, &home()),
            PathBuf::from("/h/AppData/Local/Programs/Common/CLAP")
        );
        assert_eq!(
            plugin_dir(Platform::Windows, Format::Standalone, &home()),
            PathBuf::from("/h/AppData/Local/Programs/sweetspot")
        );
    }
}
