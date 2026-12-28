use tauri::WebviewWindow;
use tauri_runtime_cef::{WebviewCefExt, cef::ImplBrowser};
use tokio::sync::oneshot;

const FAILED: &str = "WEBVIEW_RELOAD_FAILED";
type ReloadResult = Result<(), &'static str>;

#[derive(Debug, PartialEq, Eq)]
enum ReloadMode {
    Normal,
    FromOrigin,
}

impl ReloadMode {
    fn for_window(label: &str, ignore_cache: bool) -> Result<Self, &'static str> {
        if label != "main" {
            return Err("WEBVIEW_RELOAD_UNAVAILABLE");
        }
        Ok(if ignore_cache {
            Self::FromOrigin
        } else {
            Self::Normal
        })
    }
}

#[tauri::command]
pub async fn reload_webview(window: WebviewWindow, ignore_cache: bool) -> ReloadResult {
    match ReloadMode::for_window(window.label(), ignore_cache)? {
        ReloadMode::Normal => window.reload().map_err(|_| FAILED),
        ReloadMode::FromOrigin => {
            let (started, result) = oneshot::channel();
            window
                .with_cef_webview(move |view| {
                    // 只在 CEF 的 UI 线程使用当前浏览器，主窗口之外的页面不能发起刷新。
                    view.browser().reload_ignore_cache();
                    let _ = started.send(());
                })
                .map_err(|_| FAILED)?;
            result.await.map_err(|_| FAILED)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::ReloadMode;

    #[test]
    fn main_window_supports_both_reload_modes() {
        assert_eq!(
            ReloadMode::for_window("main", false),
            Ok(ReloadMode::Normal)
        );
        assert_eq!(
            ReloadMode::for_window("main", true),
            Ok(ReloadMode::FromOrigin)
        );
    }

    #[test]
    fn other_windows_cannot_reload() {
        for ignore_cache in [false, true] {
            assert_eq!(
                ReloadMode::for_window("secondary", ignore_cache),
                Err("WEBVIEW_RELOAD_UNAVAILABLE")
            );
        }
    }
}
