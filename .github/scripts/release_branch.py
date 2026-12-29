"""核对拉取请求的目标分支和发布提交的来源。"""
import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import quote


VERSION = r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)"
PURPOSE = r"(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)/[a-z0-9]+(?:-[a-z0-9]+)*"
GOVERNANCE = {
    ".gitignore", ".gitattributes", ".editorconfig", ".github/CODEOWNERS",
    "scripts/check_staged.py", "scripts/test_check_staged.py",
    "scripts/auto_release.py", "scripts/test_auto_release.py",
}


def release_version(branch):
    match = re.fullmatch("release/(" + VERSION + ")", branch)
    return match[1] if match else None


def development(branch):
    return len(branch) <= 64 and re.fullmatch(PURPOSE, branch) is not None


# 只允许退役已核对的仓库说明和空子仓清单。内容改变后必须重新走版本分支。
RETIRED_METADATA = {
    ".repository.json": b"1a65a6e93636777f1633d1e9ef7f7a07a5a4d4dd",
    "owner.json": b"eec91a79f015d6a1bbc99131db216313b52d13d8",
    "resources/repositories.json": b"e2766dbc537a46823c33d6da81e737d84537db3c",
}
PLUGIN_GUIDES = {"resources/plugins/README.md", "resources/plugins/README.zh-CN.md"}


def maintenance(base, head):
    # 关闭重命名检测，两端路径都会进入分类。文档必须是普通文件。
    changes = subprocess.check_output([
        "git", "diff", "--no-renames", "--raw", "--no-abbrev", "-z", base + "..." + head, "--",
    ]).split(b"\0")
    if len(changes) < 3 or changes.pop() != b"":
        return False
    fields = iter(changes)
    entries = {name.decode("utf-8"): header.lstrip(b":").split()
               for header, name in zip(fields, fields, strict=True)}
    moved = PLUGIN_GUIDES.intersection(entries)
    if moved and moved != PLUGIN_GUIDES:
        return False
    for path, (before, after, old, _, status) in entries.items():
        if not {before, after} <= {b"100644", b"100755", b"000000"}:
            return False
        if path in RETIRED_METADATA or path in PLUGIN_GUIDES:
            if (before, after, status) != (b"100644", b"000000", b"D"):
                return False
            if path in PLUGIN_GUIDES:
                # 双语插件文档只能原样迁入 docs，禁止修改内容、模式或覆盖已有目标。
                target = entries.get(path.replace("resources/", "docs/", 1))
                if not target or (target[0], target[1], target[3], target[4]) != (
                        b"000000", b"100644", old, b"A"):
                    return False
            elif old != RETIRED_METADATA[path]:
                return False
            continue
        test = (
            path.startswith(("test/", "tests/")) or
            re.search(r"(?:^|/)(?:test_[^/]+\.py|[^/]+(?:\.test\.[^/]+|_test\.go))$", path)
        )
        if path not in GOVERNANCE and not (test or
            path.endswith(".md") and ("/" not in path or path.startswith("docs/"))
            or path.startswith(".github/scripts/") and path.endswith(".py")
            or path.startswith(".github/workflows/") and path.endswith((".yml", ".yaml"))
        ):
            return False
    return True


def api(path, pages=False):
    args = ["gh", "api"]
    if pages:
        args += ["--paginate", "--slurp"]
    data = json.loads(subprocess.check_output([*args, "repos/" + os.environ["GITHUB_REPOSITORY"] + "/" + path]))
    return [item for page in data for item in page] if pages else data


def require_main_checks(revision):
    """建标与标签运行独立核对同一主线推送的完整源码验收。"""
    if not re.fullmatch("[a-f0-9]{40}", revision):
        raise ValueError("Invalid main revision")
    runs = api(f"actions/workflows/desktop.yml/runs?branch=main&event=push&head_sha={revision}")
    candidates = [run for run in runs["workflow_runs"]
                  if run["head_sha"] == revision and run["head_branch"] == "main"
                  and run["event"] == "push" and run["path"] == ".github/workflows/desktop.yml"
                  and run["repository"]["full_name"] == os.environ["GITHUB_REPOSITORY"]]
    if not candidates:
        raise ValueError("Missing Desktop check for this main revision")
    run = max(candidates, key=lambda item: (item["run_number"], item["run_attempt"]))
    if run["status"] != "completed" or run["conclusion"] != "success":
        raise ValueError("The latest main Desktop check has not passed")
    jobs = api(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100")["jobs"]
    checks = {"Verify source and select checks", "Web, Go and Jenkins tests"}
    if checks - {job["name"] for job in jobs if job["conclusion"] == "success" and job["head_sha"] == revision}:
        raise ValueError("Incomplete main Desktop checks")


def frozen(branch, revision):
    required = {"update", "deletion", "non_fast_forward"}
    active = api("rules/branches/" + quote(branch, safe="") + "?per_page=100", pages=True)
    sources = {}
    repository = os.environ["GITHUB_REPOSITORY"]
    for rule in active:
        if rule["ruleset_source_type"] == "Repository" and rule["ruleset_source"] == repository:
            sources.setdefault(rule["ruleset_id"], set()).add(rule["type"])
    for rule_id, kinds in sources.items():
        if required <= kinds:
            rule = api("rulesets/" + str(rule_id))
            if (rule["target"] == "branch" and rule["enforcement"] == "active"
                    and rule["conditions"] == {"ref_name": {"include": ["refs/heads/" + branch], "exclude": []}}
                    and (rule.get("bypass_actors") == [] or
                         "bypass_actors" not in rule and rule.get("current_user_can_bypass") == "never")):
                tip = api("git/ref/heads/" + branch)["object"]
                return tip["type"] == "commit" and tip["sha"] == revision
    return False


def merged_release(revision, version):
    if not re.fullmatch("[a-f0-9]{40}", revision) or not re.fullmatch(VERSION, version):
        raise ValueError("Invalid release revision or version.")
    repository = os.environ["GITHUB_REPOSITORY"]
    branch = "release/" + version
    pulls = api("commits/" + revision + "/pulls?per_page=100", pages=True)
    matches = [pr for pr in pulls if pr.get("merged_at") and pr["merge_commit_sha"] == revision
               and pr["base"]["repo"]["full_name"] == repository and pr["base"]["ref"] == "main"
               and (pr["head"].get("repo") or {}).get("full_name") == repository and pr["head"]["ref"] == branch]
    if not matches:
        return False
    return len(matches) == 1 and frozen(branch, matches[0]["head"]["sha"])


def validate_pull(pull, repository):
    head, base = pull["head"], pull["base"]
    if base["repo"]["full_name"] != repository or not head.get("repo"):
        raise ValueError("Invalid contribution repository.")
    if not all(re.fullmatch("[a-f0-9]{40}", ref["sha"]) for ref in (base, head)):
        raise ValueError("Invalid pull request revision.")
    version = release_version(head["ref"])
    if version and base["ref"] == "main":
        if head["repo"]["full_name"] != repository or not frozen(head["ref"], head["sha"]):
            raise ValueError("The exact release branch must be frozen in this repository before merging.")
        check_version(version)
        return
    if not development(head["ref"]):
        raise ValueError("Use a development branch or a versioned release branch.")
    if release_version(base["ref"]):
        # 已合入主线的版本分支只用于追溯。
        owner = repository.split("/")[0]
        pulls = api("pulls?state=closed&base=main&head=" + owner + ":" + base["ref"] + "&per_page=100", pages=True)
        if any(pr.get("merged_at") and (pr["head"].get("repo") or {}).get("full_name") == repository
               and pr["head"]["ref"] == base["ref"] for pr in pulls):
            raise ValueError("The release branch is already merged.")
        return
    if base["ref"] != "main" or not maintenance(base["sha"], head["sha"]):
        raise ValueError("Product changes require a versioned release branch.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("operation", choices=["pull", "verify"])
    parser.add_argument("tag", nargs="?")
    parser.add_argument("revision", nargs="?")
    args = parser.parse_args()
    if args.operation == "pull":
        pull = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_bytes())["pull_request"]
        validate_pull(pull, os.environ["GITHUB_REPOSITORY"])
    else:
        if not args.tag or not args.tag.startswith("v") or not merged_release(args.revision or "", args.tag[1:]):
            raise SystemExit("The tag requires the exact merge of the matching release branch.")
        check_version(args.tag[1:], args.revision)
        require_main_checks(args.revision)


def check_version(version, revision=None):
    import tomllib
    def read(path):
        return subprocess.check_output(["git", "show", revision + ":" + path]) if revision else Path(path).read_bytes()
    desktop = json.loads(read("desktop/tauri.conf.json"))
    app = json.loads(read("config/app/app.json"))
    cargo = tomllib.loads(read("desktop/Cargo.toml").decode())
    if not all(v == version for v in (desktop["version"], app["version"], cargo["package"]["version"])):
        raise ValueError("Desktop versions must match the release branch.")


if __name__ == "__main__":
    main()
