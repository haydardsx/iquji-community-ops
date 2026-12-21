# Contributing to iQuji Ops

Use GitHub Issues to report a problem. Include the app version, operating system, expected result and steps to reproduce with fictional data. Follow the security reporting instructions for vulnerabilities. [Security](SECURITY.md)

CC BY-NC-ND 4.0 permits noncommercial adaptations, but does not permit sharing adapted material. Obtain separate permission from the copyright holder before publishing a code contribution derived from the app. In an authorized pull request, describe the behavior change and how you tested it, and retain the applicable third-party notices. [License](LICENSE) · [Build instructions](README.md)

Open product PRs against `release/X.Y.Z`, then open a release PR to `main`. Both require the desktop checks. Documentation, tests, CI and repository maintenance may target `main` directly when product code, dependencies and versions stay the same. Add user-facing changes to [CHANGELOG.md](CHANGELOG.md). After the matching release PR and main checks succeed, the maintainer runs `GITHUB_REPOSITORY=haydardsx/iquji-community-ops python3 .github/scripts/tag_release.py X.Y.Z <merge-sha>` at the merged revision to start the signed installer publication.

## Client UI

Use [Community Web](https://github.com/haydardsx/iquji-community-web) public exports and the component guide for the installed version. Target the `iquji` preset and compact density for the next release. Use Linear’s navigation hierarchy and Raycast’s precise focus and menu behavior. The workspace brand color is `#8C1C21`. Keep the white and blue Q and gear desktop icon.

- Select a resource in the sidebar or narrow-window drawer. Put each action in one place in the detail view. Preserve draft settings on refresh and ask before discarding edits.
- Distinguish saved configuration from live service state. Identify the host and impact before confirming a change. Show unknown or stale monitoring results explicitly.
- Keep logs with the relevant operation. Mark the result as read only after its log appears. Keep guided steps and direct execution permissions separate.

Before packaging, check the latest stable Community Web release on npm. Pin matching direct and transitive `@iquji-community/web-*` dependencies, update overrides and `client/bun.lock`, and migrate component APIs, styles and themes. Use the [build instructions](README.md#build-for-personal-use) and run `bun run --cwd client check:boundaries`. Verify desktop and web behavior in both languages and color modes at 375, 768 and 1440 px. Test keyboard focus, unsaved changes, confirmation and log state. Record resolved versions and results. Block packaging until migration and verification pass.

## 参与贡献

欢迎在 GitHub Issues 报告问题。请写明软件版本、操作系统、预期结果，以及用虚构数据复现问题的步骤。安全问题请使用私密报告渠道。[安全报告](SECURITY.md)

CC BY-NC-ND 4.0 允许为非商业目的制作演绎内容，但不允许分享演绎内容。公开提交基于本应用的代码改动前，请先取得权利人的单独授权。提交已获授权的改动时，请说明行为变化、验证方法，并保留适用的第三方声明。[许可正文](LICENSE) · [构建说明](README.zh-CN.md)

## 客户端界面

使用 [Community Web](https://github.com/haydardsx/iquji-community-web) 的公开出口及安装版本对应的组件指南。发包目标采用 `iquji` 主题和紧凑密度，按 Linear 的层次组织导航，按 Raycast 的方式处理焦点与菜单。工作台品牌红为 `#8C1C21`。桌面图标保留白底蓝色 Q 与齿轮。

- 在侧栏或窄窗抽屉选择资源，每个动作在详情中只出现一次。刷新保留草稿，丢弃修改前先确认。
- 区分已保存配置和实际运行状态，确认变更前说明目标主机和影响。监控结果未知或过期时明确标注。
- 从对应操作进入日志，实际展示正文后才确认已读。引导与直接操作分别授权。

发包前核对 npm 上 Community Web 的最新正式稳定版。对齐并锁定 `@iquji-community/web-*` 直接和传递依赖，更新覆盖项和 `client/bun.lock`，完成 API、样式与主题迁移。按[构建说明](README.zh-CN.md)验证，另运行 `bun run --cwd client check:boundaries`。在桌面与 Web 的 375、768、1440px 宽度实测中英文、明暗、键盘焦点、草稿、确认和日志状态。记录解析版本和结果，未完成适配或验收不得发包。
