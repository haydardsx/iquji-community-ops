"""用刚安装的宿主、Worker 与授权 MCP 客户端验收同一份临时状态。"""

from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import sys
import time
import urllib.request


LOOPBACK = urllib.request.build_opener(urllib.request.ProxyHandler({}))
PUBLIC_TEMPLATES = {"demo-backend", "demo-frontend", "pmail", "gitea"}
STARTUP_MARKERS = {
    "cef-check": (b"check failed", b"check failure", b":fatal:", b"[fatal:", b": fatal:"),
    "cef-display-source": (b"ozone_platform_x11.cc", b"gtk_compat.cc"),
    "cef-resource-source": (b"icu_util.cc", b"resource_bundle.cc"),
    "dynamic-loader": (b"error while loading shared libraries", b"dyld:", b"symbol lookup error"),
    "cef-sandbox": (b"no usable sandbox", b"suid sandbox helper",
                    b"failed to move to new namespace", b"check failed: namespace_sandbox"),
    "cef-sandbox-helper-namespace": (b"failed to move to new namespace",),
    "cef-sandbox-helper-no-root": (b"the setuid sandbox is not running as root",),
    "display": (b"cannot open display", b"failed to initialize gtk",
                b"missing x server", b"failed to open x display", b"gtk-critical",
                b"gtk-error", b"gdk-critical", b"gdk-error", b"glib-error"),
    "dbus": (b"dbus error", b"failed to connect to bus", b"failed to get session bus"),
    "cef-resources": (b"invalid file descriptor to icu data", b"failed to load icu",
                      b"failed to load locale.pak", b"unable to load resources.pak"),
    "desktop-paths": ("路径解析失败".encode(),),
    "desktop-proxy": ("代理设置初始化失败".encode(),),
    "desktop-runtime": ("运行时启动失败".encode(),),
    "tauri-setup": (b"failed to setup app",),
    "tauri-build": (b'"event":"desktop.startup_failed"',),
    "rust-panic": (b"panicked at",),
}
CEF_SANDBOX_SOURCES = (b"zygote_host_impl_linux.cc", b"setuid_sandbox_host.cc")
CEF_SANDBOX_LOCATION = re.compile(
    rb"(zygote_host_impl_linux|setuid_sandbox_host)\.cc[:(]([1-9][0-9]{0,3})\)?\]"
)
CEF_SANDBOX_FAILURES = {
    "cef-sandbox-unavailable": (b"no usable sandbox", b"namespace_sandbox"),
    "cef-sandbox-helper-invalid": (b"suid sandbox helper binary",),
    "cef-sandbox-zygote-launch": (b"failed to launch zygote process", b"check failed: process.isvalid()"),
    "cef-sandbox-zygote-exit": (b"zygote process exited prematurely",),
    "cef-sandbox-zygote-handshake": (b"failed to receive boot message", b"failed to receive hello message",
                                     b"received invalid process id", b"unexpected zygote"),
    "cef-sandbox-invalid-argument": (b"invalid argument",),
}


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


@contextmanager
def running(executable, env, log_path):
    with log_path.open("wb") as log:
        process = subprocess.Popen([executable], env=env, stdout=log, stderr=log)
        try:
            yield process
        finally:
            if process.poll() is None:
                if os.name == "nt":
                    subprocess.run(["taskkill", "/pid", str(process.pid), "/t", "/f"],
                                   check=True, stdout=subprocess.DEVNULL)
                else:
                    process.terminate()
                try:
                    process.wait(25)
                except subprocess.TimeoutExpired:
                    process.kill()
                    process.wait(5)


def request(port, endpoint, token=None, data=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    body = None if data is None else json.dumps(data).encode()
    query = urllib.request.Request(f"http://127.0.0.1:{port}{endpoint}", body, headers)
    with LOOPBACK.open(query, timeout=4) as response:
        return response.read()


def linux_sandbox_state(host):
    def read_value(path, table):
        try:
            return table.get(path.read_text(encoding="ascii").strip(), "unknown")
        except (OSError, UnicodeError):
            return "unknown"

    try:
        nosuid = "yes" if os.statvfs(host).f_flag & os.ST_NOSUID else "no"
    except OSError:
        nosuid = "unknown"
    try:
        fields = Path("/proc/self/status").read_text(encoding="ascii").splitlines()
        values = [line.partition(":")[2].strip() for line in fields if line.startswith("NoNewPrivs:")]
        no_new_privs = {"0": "no", "1": "yes"}.get(values[0], "unknown") if values else "unknown"
    except (OSError, UnicodeError):
        no_new_privs = "unknown"
    apparmor = read_value(Path("/proc/sys/kernel/apparmor_restrict_unprivileged_userns"),
                          {"0": "open", "1": "restricted"})
    helper = "executable" if os.access(host.with_name("chrome-sandbox"), os.X_OK) else "unavailable"
    override = "set" if "CHROME_DEVEL_SANDBOX" in os.environ else "unset"
    return (f"nosuid={nosuid},no-new-privs={no_new_privs},apparmor-userns={apparmor},"
            f"helper={helper},helper-override={override}")


def startup_failure(message, process, logs, sandbox_state=None):
    categories = set()
    locations = set()
    for path in logs:
        try:
            with path.open("rb") as stream:
                # 日志可能含本机路径或授权数据，只读取末尾并回报固定分类。
                stream.seek(max(0, path.stat().st_size - 256 * 1024))
                sample = stream.read(256 * 1024).lower()
        except OSError:
            continue
        categories.update(category for category, markers in STARTUP_MARKERS.items()
                          if any(marker in sample for marker in markers))
        if any(source in sample for source in CEF_SANDBOX_SOURCES):
            # 只把同一行的致命错误关联到沙箱，避免将普通警告误报为根因。
            for line in sample.splitlines():
                if (any(source in line for source in CEF_SANDBOX_SOURCES)
                        and any(marker in line for marker in STARTUP_MARKERS["cef-check"])):
                    categories.add("cef-sandbox-source")
                    categories.update(category for category, markers in CEF_SANDBOX_FAILURES.items()
                                      if any(marker in line for marker in markers))
                    if match := CEF_SANDBOX_LOCATION.search(line):
                        source, number = match.groups()
                        locations.add(f"{source.decode('ascii')}.cc:{number.decode('ascii')}")
    status = process.poll()
    description = "仍在运行" if status is None else f"退出码 {status}"
    if status == -5:
        categories.add("signal-trap")
    states = []
    for path in logs:
        try:
            size = path.stat().st_size
            state = "written" if size else "empty"
        except OSError:
            state = "missing"
        label = {"desktop.log": "desktop", "cef.log": "cef",
                 "provision.log": "provision"}.get(path.name, "runtime")
        states.append(label + "=" + state)
    summary = ", ".join(sorted(categories)) or "unknown"
    source_lines = "，CEF 位置 " + ",".join(sorted(locations)[:4]) if locations else ""
    sandbox = f"，Linux 沙箱 {sandbox_state}" if sandbox_state else ""
    return RuntimeError(
        f"{message}（{description}，分类 {summary}，日志 {','.join(states)}{source_lines}{sandbox}）"
    )


def wait_ready(process, state, message, logs, sandbox_state=None):
    deadline = time.monotonic() + 90
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise startup_failure(message, process, logs, sandbox_state)
        try:
            port = int((state / "automation.port").read_text())
            if json.loads(request(port, "/health")).get("ok") is True:
                return port
        except (OSError, ValueError):
            pass
        time.sleep(0.3)
    raise startup_failure(message, process, logs, sandbox_state)


def smoke(host, resources, work, identifier):
    host, resources, work = host.resolve(), resources.resolve(), work.resolve()
    state = work / "state"
    state.mkdir()
    suffix = ".exe" if os.name == "nt" else ""
    server = resources / "runtime" / ("iquops-server" + suffix)
    mcp = resources / "runtime" / ("iquops-mcp" + suffix)
    env = {key: value for key, value in os.environ.items() if not key.startswith("IQUOPS_")}
    env["IQUOPS_STATE_DIR"] = str(state)
    host_log = work / "desktop.log"
    host_logs = [host_log]
    sandbox_state = None
    if sys.platform == "linux":
        cache = work / "cache"
        env["XDG_CACHE_HOME"] = str(cache)
        host_logs.append(cache / identifier / "cef" / "cef.log")
        # Popen 继承验收进程的 NoNewPrivs，读取时不依赖短寿命的宿主进程。
        sandbox_state = linux_sandbox_state(host)
    owner_key = secrets.token_hex(32)
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        provision_port = listener.getsockname()[1]
    # 用随包服务的窗口授权接口创建一次性客户端，再从正式桌面进程读回数据。
    fixture_env = env | {
        "IQUOPS_API_HOST": "127.0.0.1",
        "IQUOPS_API_PORT": str(provision_port),
        "IQUOPS_AUTOMATION_WINDOW": owner_key,
        "IQUOPS_SQLITE_PATH": str(state / "state.sqlite"),
        "IQUOPS_MCP_BINARY": str(mcp),
        "IQUOPS_REPOSITORY_ROOT": str(resources),
        "IQUOPS_FRONTEND_DIR": str(resources / "client"),
    }
    provision_log = work / "provision.log"
    with running(server, fixture_env, provision_log) as fixture:
        port = wait_ready(fixture, state, "随包授权服务启动失败", [provision_log])
        grant = {"name": "Release verification", "permissions": [
            {"command": "templates_list", "mode": "direct", "targets": []}
        ]}
        result = json.loads(request(port, "/api/automation/window/grant", owner_key, grant))
        client = result["config"]["mcpServers"]["iquops"]
        require(Path(client["command"]) == mcp, "MCP 授权返回的程序与安装包不符")
        require(Path(client["env"]["IQUOPS_STATE_DIR"]) == state, "MCP 配置指向错误的状态目录")
    (state / "automation.port").unlink(missing_ok=True)
    with running(host, env, host_log) as desktop:
        port = wait_ready(desktop, state, "安装后的桌面宿主未启动 API", host_logs, sandbox_state)
        require(b"iQuji Ops" in request(port, "/"), "桌面入口没有提供产品页面")
        expected = {"worker.started", "desktop.window_ready"}
        deadline = time.monotonic() + 45
        while time.monotonic() < deadline:
            observed = set()
            for line in host_log.read_bytes().splitlines():
                try:
                    observed.add(json.loads(line).get("event"))
                except (ValueError, AttributeError):
                    continue
            if expected <= observed:
                break
            if desktop.poll() is not None:
                raise startup_failure("桌面进程提前退出", desktop, host_logs, sandbox_state)
            time.sleep(0.25)
        if not expected <= observed:
            raise startup_failure("窗口或 Worker 未就绪", desktop, host_logs, sandbox_state)
        client_env = env | client["env"]
        def call(command):
            return subprocess.run([mcp, "call", command], env=client_env,
                                  capture_output=True, timeout=15)
        templates = call("templates_list")
        require(templates.returncode == 0, "随包 MCP 未能读回已授权模板")
        items = json.loads(templates.stdout)["items"]
        require(len(items) == 4 and {item["id"] for item in items} == PUBLIC_TEMPLATES,
                "安装后的默认模板清单不符")
        denied = call("projects_list")
        require(denied.returncode != 0 and
                json.loads(denied.stdout)["errorCode"] == "AUTOMATION_PERMISSION_DENIED",
                "MCP 没有拒绝未授权的项目查询")
        if sys.platform == "darwin":
            # 按本次启动的 PID 请求 AppKit 退出，避免命中已安装的同标识应用。
            script = ("ObjC.import('AppKit'); function run(argv) { return "
                      "$.NSRunningApplication.runningApplicationWithProcessIdentifier(Number(argv[0])).terminate }")
            # 保留未完成的 HTTP 请求，覆盖 API 等待客户端关闭连接的退出场景。
            with socket.create_connection(("127.0.0.1", port), timeout=4) as pending:
                pending.sendall(b"GET /health HTTP/1.1\r\nHost: localhost\r\n")
                result = subprocess.run(["osascript", "-l", "JavaScript", "-e", script, str(desktop.pid)],
                                        capture_output=True, text=True, check=True, timeout=15)
                require(result.stdout.strip() == "true", "macOS 未接受宿主退出请求")
                require(desktop.wait(timeout=45) == 0, "桌面宿主退出失败")
            require(host_log.read_bytes().count(b'"event":"desktop.sidecar_stopped"') == 2,
                    "宿主退出时未等候 API 和 Worker 停止")
