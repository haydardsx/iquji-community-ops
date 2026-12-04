"""核对已合入的版本、发行说明和桌面检查后创建正式标签。"""

import argparse
import json
import os
from pathlib import Path
import subprocess

from release_branch import api, check_version, merged_release


PROJECT = "haydardsx/iquji-community-ops"
CHECKS = {"Web, Go and Jenkins tests", "Package linux-amd64", "Package macos-arm64",
          "Package macos-x64", "Package windows-x64"}


def issue(version, revision):
    if os.environ.get("GITHUB_REPOSITORY") != PROJECT or not merged_release(revision, version):
        raise ValueError("The tag requires the checked merge of the frozen release branch")
    check_version(version, revision)
    if subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip() != revision:
        raise ValueError("Check out the exact merged revision")
    if f"## [{version}]" not in Path("CHANGELOG.md").read_text(encoding="utf-8"):
        raise ValueError("Add versioned release notes to CHANGELOG.md")
    runs = api(f"actions/workflows/desktop.yml/runs?branch=main&event=push&head_sha={revision}")
    completed = [run for run in runs["workflow_runs"] if run["head_sha"] == revision and run["conclusion"] == "success"]
    if not completed:
        raise ValueError("The exact main revision has no successful Desktop run")
    run = max(completed, key=lambda item: (item["run_number"], item["run_attempt"]))
    jobs = api(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100")["jobs"]
    if CHECKS - {job["name"] for job in jobs if job["conclusion"] == "success"}:
        raise ValueError("The completed Desktop run lacks a required platform check")
    tag = "v" + version
    ref = "refs/tags/" + tag
    existing = [item for item in api("git/matching-refs/tags/" + tag) if item["ref"] == ref]
    if not existing:
        subprocess.run(["gh", "api", "--method", "POST", f"repos/{PROJECT}/git/refs", "--input", "-"],
                       input=json.dumps({"ref": ref, "sha": revision}), text=True, check=True,
                       stdout=subprocess.DEVNULL)
    resolved = api("git/ref/tags/" + tag)["object"]
    if resolved["type"] != "commit" or resolved["sha"] != revision:
        raise ValueError("The tag points to another revision")
    return tag


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    parser.add_argument("revision")
    arguments = parser.parse_args()
    print(issue(arguments.version, arguments.revision))
