# Contributing to iQuji Ops

Use GitHub Issues to report a problem. Include the app version, operating system, expected result and steps to reproduce with fictional data. Follow the security reporting instructions for vulnerabilities. [Security](SECURITY.md)

CC BY-NC-ND 4.0 permits noncommercial adaptations, but does not permit sharing adapted material. Obtain separate permission from the copyright holder before publishing a code contribution derived from the app. In an authorized pull request, describe the behavior change and how you tested it, and retain the applicable third-party notices. [License](LICENSE) · [Build instructions](README.md)

Open product PRs against `release/X.Y.Z`, then open a release PR to `main`. Both require the desktop checks. Documentation, tests, CI and repository maintenance may target `main` directly when product code, dependencies and versions stay the same. Add user-facing changes to [CHANGELOG.md](CHANGELOG.md). After the matching release PR and main checks succeed, the maintainer runs `GITHUB_REPOSITORY=haydardsx/iquji-community-ops python3 .github/scripts/tag_release.py X.Y.Z <merge-sha>` at the merged revision to start the signed installer publication.

## 参与贡献

欢迎在 GitHub Issues 报告问题。请写明软件版本、操作系统、预期结果，以及用虚构数据复现问题的步骤。安全问题请使用私密报告渠道。[安全报告](SECURITY.md)

CC BY-NC-ND 4.0 允许为非商业目的制作演绎内容，但不允许分享演绎内容。公开提交基于本应用的代码改动前，请先取得权利人的单独授权。提交已获授权的改动时，请说明行为变化、验证方法，并保留适用的第三方声明。[许可正文](LICENSE) · [构建说明](README.zh-CN.md)
