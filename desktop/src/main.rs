mod diagnostic;
mod external_url;
mod network_settings;
mod paths;
mod runtime;
mod webview_reload;

use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};
use std::time::Duration;

use diagnostic::emit;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};
use tokio::process::Child;
use tokio::sync::Mutex;

const WORKER_STOP_GRACE: Duration = Duration::from_secs(30);
// 收到 SIGTERM 后，Go 桌面 API 最多用 10 秒关闭服务，再释放状态文件。
#[cfg(unix)]
const API_STOP_GRACE: Duration = Duration::from_secs(12);
#[cfg(not(unix))]
const API_STOP_GRACE: Duration = Duration::from_secs(5);

struct Children {
    api: Mutex<Option<Child>>,
    worker: Mutex<Option<Child>>,
    restart: Mutex<()>,
    shutting_down: AtomicBool,
    paths: paths::Paths,
    port: u16,
    window_key: String,
}

#[tauri_runtime_cef::cef_entry_point]
fn main() {
    #[cfg(target_os = "macos")]
    let signals = capture_shutdown_signals();
    let app = tauri::Builder::default()
        .runtime(tauri_runtime_cef::Cef::default())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            focus_main(app);
        }))
        .invoke_handler(tauri::generate_handler![
            external_url::open_external_url,
            automation_window_key,
            network_settings::network_proxy_settings,
            network_settings::save_network_proxy_settings,
            webview_reload::reload_webview,
        ])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            restore_shutdown_signals(signals)?;
            let handle = app.handle().clone();
            let paths = paths::Paths::resolve(&handle)
                .map_err(|error| std::io::Error::other(format!("路径解析失败：{error}")))?;
            // Tauri 将 devUrl 视为本地来源，开发版主窗口不会命中正式版的远程页面授权。
            if paths.dev {
                app.add_capability(
                    tauri::ipc::CapabilityBuilder::new("dev-main-desktop")
                        .window("main")
                        .permission("allow-reload-webview")
                        .permission("allow-open-external-url")
                        .permission("allow-network-proxy-settings")
                        .permission("allow-save-network-proxy-settings"),
                )?;
            }
            let network_proxy = Arc::new(network_settings::NetworkProxy::default());
            network_proxy
                .initialize(&paths.state_dir)
                .map_err(|error| {
                    std::io::Error::other(format!("代理设置初始化失败：{}", error.message))
                })?;
            let mut key = [0u8; 32];
            getrandom::fill(&mut key).map_err(|_| std::io::Error::other("无法初始化本地自动化"))?;
            let window_key = hex::encode(key);
            let started = tauri::async_runtime::block_on(runtime::start(
                &paths,
                &network_proxy,
                None,
                &window_key,
            ))
            .map_err(|error| std::io::Error::other(format!("运行时启动失败：{error}")))?;
            let port = started.port;
            app.manage(network_proxy);
            app.manage(Children {
                api: Mutex::new(Some(started.api)),
                worker: Mutex::new(Some(started.worker)),
                restart: Mutex::new(()),
                shutting_down: AtomicBool::new(false),
                paths: paths.clone(),
                port,
                window_key,
            });
            let url = if paths.dev {
                "http://127.0.0.1:5174".to_string()
            } else {
                format!("http://127.0.0.1:{port}")
            };
            #[allow(unused_mut)]
            let mut window_builder = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::External(
                    url.parse::<tauri::Url>()
                        .map_err(|error| std::io::Error::other(error.to_string()))?,
                ),
            )
            .title(if paths.dev {
                "iQuji Ops Dev"
            } else {
                "iQuji Ops"
            })
            .inner_size(1440.0, 960.0)
            .min_inner_size(1100.0, 760.0)
            .resizable(true)
            .on_new_window(|url, _features| {
                // 拦截 target="_blank" 与 window.open，仅将合法 http/https 地址交给系统浏览器。
                if let Ok(parsed) = external_url::parse_external_http_url(url.as_str())
                    && external_url::spawn_system_browser(&parsed).is_err()
                {
                    emit(
                        "error",
                        "external_url_failed",
                        "外部链接打开失败",
                        Some("EXTERNAL_URL_OPEN_FAILED"),
                    );
                }
                tauri::webview::NewWindowResponse::Deny
            });

            #[cfg(target_os = "macos")]
            {
                window_builder = window_builder
                    .decorations(true)
                    .title_bar_style(tauri::TitleBarStyle::Overlay)
                    .hidden_title(true)
                    // CEF 将第二个参数加到原生按钮高度上，增量 30pt 使灯心落在 56pt 顶栏中线。
                    .traffic_light_position(tauri::LogicalPosition::new(20.0, 30.0));
            }

            if let Err(error) = window_builder.build().and_then(|window| window.show()) {
                tauri::async_runtime::block_on(stop_runtime(&handle));
                return Err(error.into());
            }
            emit("info", "window_ready", "桌面窗口已就绪", None);
            monitor(handle.clone());
            install_signal_shutdown(handle);
            Ok(())
        })
        .build(tauri::generate_context!());
    let app = app.unwrap_or_else(|_| {
        emit(
            "error",
            "startup_failed",
            "桌面宿主启动失败",
            Some("DESKTOP_STARTUP_FAILED"),
        );
        std::process::exit(1);
    });

    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            focus_main(app);
        }
        if let RunEvent::Exit = event {
            // macOS 的系统退出请求可直接进入 Exit，须在返回系统前等待侧车释放状态锁。
            tauri::async_runtime::block_on(stop_runtime(app));
        }
    });
}

fn focus_main(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn monitor(handle: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(2)).await;
            let state = handle.state::<Children>();
            if state.shutting_down.load(Ordering::SeqCst) {
                return;
            }
            let exited = {
                let mut api = state.api.lock().await;
                match api.as_mut().map(tokio::process::Child::try_wait) {
                    Some(Ok(Some(status))) => Some(("api", status.to_string())),
                    _ => None,
                }
            };
            if let Some((label, status)) = exited {
                emit(
                    "error",
                    "sidecar_exited",
                    &format!("{label} 意外退出（{status}）"),
                    Some("SIDECAR_EXITED"),
                );
                stop_runtime(&handle).await;
                handle.exit(1);
                return;
            }
            let exited = {
                let mut worker = state.worker.lock().await;
                match worker.as_mut().map(tokio::process::Child::try_wait) {
                    Some(Ok(Some(status))) => Some(("worker", status.to_string())),
                    _ => None,
                }
            };
            if let Some((label, status)) = exited {
                emit(
                    "error",
                    "sidecar_exited",
                    &format!("{label} 意外退出（{status}）"),
                    Some("SIDECAR_EXITED"),
                );
                stop_runtime(&handle).await;
                handle.exit(1);
                return;
            }
        }
    });
}

async fn stop_runtime(handle: &tauri::AppHandle) {
    let state = handle.state::<Children>();
    let _restart = state.restart.lock().await;
    // 信号处理与窗口退出可能同时到达，后到的调用需等前一次清理结束。
    if state.shutting_down.swap(true, Ordering::SeqCst) {
        return;
    }
    {
        let mut worker = state.worker.lock().await;
        runtime::stop(&mut worker, "worker", WORKER_STOP_GRACE).await;
    }
    {
        let mut api = state.api.lock().await;
        runtime::stop(&mut api, "api", API_STOP_GRACE).await;
    }
    emit("info", "stopped", "桌面运行服务已停止", None);
}

pub(crate) async fn restart_runtime(handle: &tauri::AppHandle) -> Result<(), String> {
    let state = handle.state::<Children>();
    let _restart = state.restart.lock().await;
    if state.shutting_down.load(Ordering::SeqCst) {
        return Err("IQUOPS_RUNTIME_SHUTTING_DOWN".to_string());
    }
    {
        let mut worker = state.worker.lock().await;
        runtime::stop(&mut worker, "worker", WORKER_STOP_GRACE).await;
    }
    {
        let mut api = state.api.lock().await;
        runtime::stop(&mut api, "api", API_STOP_GRACE).await;
    }
    let network_proxy = handle.state::<Arc<network_settings::NetworkProxy>>();
    let started = runtime::start(
        &state.paths,
        &network_proxy,
        Some(state.port),
        &state.window_key,
    )
    .await?;
    *state.api.lock().await = Some(started.api);
    *state.worker.lock().await = Some(started.worker);
    Ok(())
}

// macOS 上 CEF 初始化时接管终止信号。Tokio 会串联已有处理器，须先恢复宿主原有的处理器，
// 避免 Chromium 在 Go 侧车完成清理前直接退出进程。
#[cfg(target_os = "macos")]
fn capture_shutdown_signals() -> [(libc::c_int, libc::sigaction); 2] {
    [libc::SIGTERM, libc::SIGINT].map(|signal| {
        let mut action = std::mem::MaybeUninit::uninit();
        // 传入空的新处理器只读取当前配置，成功后内核才写入完整的 sigaction。
        let result = unsafe { libc::sigaction(signal, std::ptr::null(), action.as_mut_ptr()) };
        assert_eq!(result, 0, "无法读取退出信号处理器");
        (signal, unsafe { action.assume_init() })
    })
}

#[cfg(target_os = "macos")]
fn restore_shutdown_signals(signals: [(libc::c_int, libc::sigaction); 2]) -> std::io::Result<()> {
    for (signal, action) in signals {
        // 两个处理器均取自本进程，且与读取时的信号一一对应。
        if unsafe { libc::sigaction(signal, &action, std::ptr::null_mut()) } != 0 {
            return Err(std::io::Error::last_os_error());
        }
    }
    Ok(())
}

fn install_signal_shutdown(handle: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        #[cfg(unix)]
        {
            use tokio::signal::unix::{SignalKind, signal};
            let mut terminate = signal(SignalKind::terminate()).ok();
            let mut interrupt = signal(SignalKind::interrupt()).ok();
            tokio::select! {
                () = async {
                    if let Some(signal) = terminate.as_mut() {
                        signal.recv().await;
                    } else {
                        std::future::pending::<()>().await;
                    }
                } => {}
                () = async {
                    if let Some(signal) = interrupt.as_mut() {
                        signal.recv().await;
                    } else {
                        std::future::pending::<()>().await;
                    }
                } => {}
            }
        }
        #[cfg(not(unix))]
        {
            let _ = tokio::signal::ctrl_c().await;
        }
        emit("info", "shutdown", "已收到关闭信号", None);
        // CEF 收到终止信号时可能先结束事件循环，不能只依赖 Exit 回调。
        stop_runtime(&handle).await;
        handle.exit(0);
    });
}

#[tauri::command]
fn automation_window_key(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, Children>,
) -> Result<String, String> {
    let url = window.url().map_err(|_| "无法识别窗口地址")?;
    let port = if state.paths.dev { 5174 } else { state.port };
    if window.label() != "main"
        || url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port_or_known_default() != Some(port)
    {
        return Err("本窗口无权管理自动化".into());
    }
    Ok(state.window_key.clone())
}
