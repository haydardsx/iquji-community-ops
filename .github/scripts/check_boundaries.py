"""按改动范围提示结构审查，保留内容和 UI 边界检查的阻断能力。"""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys

SOURCE = {".css", ".go", ".groovy", ".html", ".js", ".jsx", ".json", ".mjs", ".py",
          ".rs", ".sh", ".sql", ".toml", ".ts", ".tsx", ".vue", ".yaml", ".yml"}


def review_paths(base):
    if not re.fullmatch(r"[0-9a-f]{40}", base):
        return None
    diff = subprocess.run(["git", "diff", "--name-only", "--no-renames", "-z", base, "HEAD", "--"],
                          capture_output=True, text=True)
    return set(diff.stdout.split("\0")) if diff.returncode == 0 else None


def long_files(selected=None):
    files = subprocess.check_output(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"])
    for name in files.decode().split("\0"):
        if selected is not None and name not in selected:
            continue
        path = Path(name)
        if path.suffix not in SOURCE or path.is_symlink() or not path.is_file() or path.stat().st_size > 10 * 1024 * 1024:
            continue
        data = path.read_bytes()
        if b"\0" in data:
            continue
        lines = data.count(b"\n") + int(not data.endswith(b"\n"))
        if lines > 600:
            yield name, lines


def review(lines):
    if lines > 1000:
        return "必须进行结构审查，职责清晰且内聚良好时可保留"
    if lines > 800:
        return "重点审查职责混杂、过度耦合和代码组织"
    if lines > 600:
        return "请评估职责、内部结构和可维护性"
    return None


def check_result(result, files):
    if result.returncode == 0:
        return True
    if result.returncode != 1 or not result.stderr.strip():
        return False
    # 旧版客户端将文件规模与其他错误写到同一诊断流。只识别已复核行数的精确诊断。
    expected = {f"{name}: 源码超过 600 行" for name in files}
    for line in result.stderr.splitlines():
        try:
            row = json.loads(line)
        except ValueError:
            return False
        if not (isinstance(row, dict) and row.get("event") == "tool.community_check_failed"
                and row.get("errorCode") == "COMMUNITY_BOUNDARY_FAILED"
                and row.get("level") == "error" and row.get("message") in expected):
            return False
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--review-only", action="store_true")
    args = parser.parse_args()
    changed = review_paths(os.getenv("CI_REVIEW_BASE", ""))
    files = dict(long_files(changed if args.review_only else None))
    for name, lines in files.items():
        if changed is None or name in changed:
            print(f"{json.dumps(name, ensure_ascii=False)}（{lines} 行）{review(lines)}", file=sys.stderr)
    if not args.review_only:
        # 仅在子进程中取得结构化诊断，CI 日志不回显可能包含敏感信息的错误详情。
        env = {key: value for key, value in os.environ.items() if key != "CI"}
        result = subprocess.run(["bun", "client/scripts/check-boundaries.mjs", "--locations"],
                                capture_output=True, text=True, env=env)
        if not check_result(result, files):
            if not os.getenv("CI"):
                print(result.stderr, file=sys.stderr)
            raise SystemExit("请检查项目文件或组件依赖边界")


if __name__ == "__main__":
    main()
