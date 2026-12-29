"""核对暂存树或 CI 检出树，按实际差异选择需要执行的检查。"""
import argparse
import ast
import json
import os
from pathlib import Path, PurePosixPath
import posixpath
import re
import subprocess
from urllib.parse import unquote, urlsplit


GUIDES = {"README.md", "README.zh-CN.md"}
BUILD_INPUTS = {"client/package.json", "client/bun.lock", "server/go.mod", "server/go.sum",
                "agent/go.mod", "agent/go.sum", "desktop/Cargo.toml", "desktop/Cargo.lock"}


def git(*args):
    return subprocess.check_output(["git", *args]).decode().rstrip("\n")


def changes(base, revision):
    raw = git("diff", "--raw", "--no-renames", "-z", base, revision, "--").split("\0")
    if raw.pop():
        raise ValueError("Git 原始差异缺少结束标记")
    fields = iter(raw)
    for header, path in zip(fields, fields, strict=True):
        before, after, *_ = header.removeprefix(":").split()
        yield path, before, after


def classify(entries):
    selected = set()
    found = False
    for name, before, after in entries:
        found = True
        if {before, after} - {"000000", "100644"}:
            return "full"
        path = PurePosixPath(name)
        if name in GUIDES | {"CONTRIBUTING.md", "SECURITY.md"} or (
                name.startswith("docs/") and path.suffix == ".md"):
            continue
        if name.startswith("client/src/") and path.suffix in {".ts", ".tsx", ".css"}:
            selected.add("web")
        elif name.startswith(("server/internal/", "server/pkg/")) and path.suffix == ".go":
            selected.add("server")
        elif name.startswith("agent/") and path.suffix == ".go":
            selected.add("agent")
        else:
            return "full"
    if len(selected) > 1 or not found:
        return "full"
    return next(iter(selected), "docs")


def workflow_mode(pull, entries):
    if not pull or pull["head"]["ref"].startswith("release/") or pull["head"]["ref"] == "main":
        return "full"
    return classify(entries)


def validate_assets(paths, links):
    for name in paths:
        if name.startswith("resources/"):
            if not re.fullmatch(r"resources/screenshots/[a-z0-9-]+\.png", name):
                raise ValueError(f"根资源目录仅存放说明截图 {name}")
            if not all(name in links.get(guide, set()) for guide in GUIDES):
                raise ValueError(f"请从两份说明引用截图或移除闲置文件 {name}")
        if name.startswith("server/resources/") and not name.startswith("server/resources/runtime/"):
            raise ValueError(f"服务端资源必须有明确的运行时用途 {name}")


def check_inputs(entries):
    files = {}
    for row in entries:
        if not row:
            continue
        meta, name = row.split("\t", 1)
        mode = meta.split()[0]
        if mode not in {"100644", "100755"} and (
                name in BUILD_INPUTS or name.startswith(("resources/", "server/resources/"))):
            raise ValueError(f"构建与资源输入必须是普通文件 {name}")
        files[name] = mode
    missing = BUILD_INPUTS - files.keys()
    if missing:
        raise ValueError("缺少构建入口或锁文件 " + ", ".join(sorted(missing)))
    return set(files)


def validate_tree(revision):
    files = check_inputs(git("ls-tree", "-rz", revision).split("\0"))
    links = {}
    for name in sorted(files):
        if not name.endswith(".md") or name.startswith("desktop/license-sources/"):
            continue
        targets = links[name] = set()
        for href in re.findall(r"\]\(([^)\s]+)", git("show", revision + ":" + name)):
            url = urlsplit(href)
            if url.scheme or url.netloc or not url.path:
                continue
            target = posixpath.normpath(posixpath.join(posixpath.dirname(name), unquote(url.path)))
            if target not in files and not any(p.startswith(target + "/") for p in files):
                raise ValueError(f"文档链接失效 {name} → {href}")
            targets.add(target)
    validate_assets(files, links)


def check_staged(revision, entries):
    for name, _, after in entries:
        if after not in {"100644", "100755"}:
            continue
        if name.endswith((".py", ".json", ".go")):
            data = subprocess.check_output(["git", "show", revision + ":" + name])
            if name.endswith(".py"):
                ast.parse(data, filename=name)
            elif name.endswith(".json"):
                json.loads(data)
            elif subprocess.check_output(["gofmt"], input=data) != data:
                raise ValueError(f"请用 gofmt 格式化 {name}")
        elif name.startswith("client/src/") and name.endswith((".ts", ".tsx", ".css")):
            source = subprocess.check_output(["git", "show", revision + ":" + name])
            # Biome 的标准输入模式将修复结果写到标准输出，不修改工作树或暂存区。
            formatted = subprocess.check_output([
                "bun", "run", "biome", "check", "--write", "--stdin-file-path=" + name.removeprefix("client/"),
            ], cwd="client", input=source)
            if formatted != source:
                raise ValueError(f"请先执行 Biome 检查并重新暂存 {name}")


def verify_target(target):
    """快速核对各平台图标及随包工具的下载摘要，安装验证留给发行。"""
    from verify_desktop import TARGETS

    system, arch, _ = TARGETS[target]
    icon_type = {"Darwin": ".icns", "Windows": ".ico", "Linux": ".png"}[system]
    desktop = Path("desktop")
    bundle = json.loads((desktop / "tauri.conf.json").read_bytes())["bundle"]
    if not bundle["active"] or not any(name.endswith(icon_type) and (desktop / name).is_file() for name in bundle["icon"]):
        raise ValueError(f"Missing installer icon for {target}")
    platform = system.lower() + "_" + ("amd64" if arch.lower() in {"x86_64", "amd64"} else arch)
    helper = (desktop / "build_support/frpc.go").read_text(encoding="utf-8")
    if not re.search(r'"' + platform + r'":\s*\{"(?:tar\.gz|zip)",\s*"[0-9a-f]{64}"\}', helper):
        raise ValueError(f"Missing pinned frpc download for {target}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ci", action="store_true")
    parser.add_argument("--target")
    args = parser.parse_args()
    if args.target:
        verify_target(args.target)
        return
    if args.ci:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())
        pull = event.get("pull_request") if os.environ["GITHUB_EVENT_NAME"] == "pull_request" else None
        revision = "HEAD"
        base = pull["base"]["sha"] if pull else revision
        mode = workflow_mode(pull, changes(base, revision))
    else:
        base, revision = "HEAD", git("write-tree")
        entries = list(changes(base, revision))
        check_staged(revision, entries)
        mode = classify(entries)
    git("diff", "--check", base, revision)
    validate_tree(revision)
    print("mode=" + mode)
    if not args.ci:
        if mode in {"web", "full"}:
            print("bun install --cwd client --frozen-lockfile && python3 -B .github/scripts/check_boundaries.py && bun run --cwd client check")
        if mode in {"server", "full"}:
            print("go -C server test -mod=readonly ./... && node --test server/tests/jenkins/*.test.mjs")
        if mode in {"agent", "full"}:
            print("go -C agent test -mod=readonly ./...")
        if mode == "full":
            print("python3 -B -m unittest discover -s .github/scripts")


if __name__ == "__main__":
    main()
