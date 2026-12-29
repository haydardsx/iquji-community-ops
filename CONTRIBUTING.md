# Contributing to iQuji Ops

Use GitHub Issues to report a problem. Include the app version, operating system, expected result and steps to reproduce with fictional data. Follow the security reporting instructions for vulnerabilities. [Security](SECURITY.md)

CC BY-NC-ND 4.0 permits noncommercial adaptations, but does not permit sharing adapted material. Obtain separate permission from the copyright holder before publishing a code contribution derived from the app. In an authorized pull request, describe the behavior change and how you tested it, and retain the applicable third-party notices. [License](LICENSE) · [Build instructions](README.md)

Open product PRs against `release/X.Y.Z`, then open a release PR to `main`. Both check source boundaries and affected modules. Each PR’s `Package` checks verify platform inputs on Linux. A push to `main` runs the complete Web, Go and Jenkins checks. Only a release tag builds and installs all four desktop packages. Documentation, tests, CI and repository maintenance may target `main` directly when product code, dependencies and versions stay the same. Add user-facing changes to [CHANGELOG.md](CHANGELOG.md). After the matching release PR and main checks succeed, the maintainer runs `GITHUB_REPOSITORY=haydardsx/iquji-community-ops python3 .github/scripts/tag_release.py X.Y.Z <merge-sha>` at the merged revision to start the signed installer publication.

## Source organization

Keep files cohesive and organized by domain. Above 600 lines, assess responsibilities, structure and maintainability. Above 800, review mixed responsibilities, coupling and organization closely. Above 1000, a structural review is mandatory. Cohesive files can stay intact. CI has no line limit. Avoid using file counts, average length or maximum length to rate quality. Split only to clarify responsibilities, simplify maintenance or enable reuse. Avoid mechanical splits, numbered names such as `part2`, unnecessary abstraction, indirection and fragmentation.

## Client UI

Use [Community Web](https://github.com/haydardsx/iquji-community-web) public exports and the component guide for the installed version. Target the `iquji` preset and compact density for the next release. Use Linear’s navigation hierarchy and Raycast’s precise focus and menu behavior. The workspace brand color is `#8C1C21`. Keep the white and blue Q and gear desktop icon.

- Select a resource in the sidebar or narrow-window drawer. Put each action in one place in the detail view. Preserve draft settings on refresh and ask before discarding edits.
- Distinguish saved configuration from live service state. Identify the host and impact before confirming a change. Show unknown or stale monitoring results explicitly.
- Keep logs with the relevant operation. Mark the result as read only after its log appears. Keep guided steps and direct execution permissions separate.

Before packaging, check the latest stable Community Web release on npm. Pin matching direct and transitive `@iquji-community/web-*` dependencies, update overrides and `client/bun.lock`, and migrate component APIs, styles and themes. Use the [build instructions](README.md#build-for-personal-use) and run `python3 -B .github/scripts/check_boundaries.py`. Verify desktop and web behavior in both languages and color modes at 375, 768 and 1440 px. Test keyboard focus, unsaved changes, confirmation and log state. Record resolved versions and results. Block packaging until migration and verification pass.

## Local checks

Run `python3 -B .github/scripts/preflight.py` after staging your changes. It checks staged files, links, and resource locations and shows which tests apply. For build commands see the [build instructions](README.md). Keep plugin guides in [docs/plugins](docs/plugins/README.md), configuration in `config/` and fixtures with their tests. Only screenshots referenced by both language editions belong in `resources/screenshots/`. The server ships its Jenkins assets from `server/resources/runtime/`.

## 参与贡献

欢迎在 GitHub Issues 报告问题。请写明软件版本、操作系统、预期结果，以及用虚构数据复现问题的步骤。安全问题请使用私密报告渠道。[安全报告](SECURITY.md)

CC BY-NC-ND 4.0 允许为非商业目的制作演绎内容，但不允许分享演绎内容。公开提交基于本应用的代码改动前，请先取得权利人的单独授权。提交已获授权的改动时，请说明行为变化、验证方法，并保留适用的第三方声明。[许可正文](LICENSE) · [构建说明](README.zh-CN.md)

PR 按改动范围检查源码和相关模块，各平台的 `Package` 状态核对图标和配套工具的下载摘要。推送到 `main` 时执行完整的 Web、Go 和 Jenkins 验收。建标和发行都要求同一主线提交已通过完整验收。只有推送发行标签时才会在四个原生平台构建、安装和验证桌面包，发布前核对同次运行的摘要与来源证明。

## 客户端界面

使用 [Community Web](https://github.com/haydardsx/iquji-community-web) 的公开出口及安装版本对应的组件指南。发包目标采用 `iquji` 主题和紧凑密度，按 Linear 的层次组织导航，按 Raycast 的方式处理焦点与菜单。工作台品牌红为 `#8C1C21`。桌面图标保留白底蓝色 Q 与齿轮。

- 在侧栏或窄窗抽屉选择资源，每个动作在详情中只出现一次。刷新保留草稿，丢弃修改前先确认。
- 区分已保存配置和实际运行状态，确认变更前说明目标主机和影响。监控结果未知或过期时明确标注。
- 从对应操作进入日志，实际展示正文后才确认已读。引导与直接操作分别授权。

发包前核对 npm 上 Community Web 的最新正式稳定版。对齐并锁定 `@iquji-community/web-*` 直接和传递依赖，更新覆盖项和 `client/bun.lock`，完成 API、样式与主题迁移。按[构建说明](README.zh-CN.md)验证，另运行 `python3 -B .github/scripts/check_boundaries.py`。在桌面与 Web 的 375、768、1440px 宽度实测中英文、明暗、键盘焦点、草稿、确认和日志状态。记录解析版本和结果，未完成适配或验收不得发包。

## 单文件规模与代码组织

按职责内聚性、领域边界和可维护性组织文件。单文件没有强制行数上限，文件数量、平均行数和最大行数均不作为质量指标。各档仅提示审查，行数不会导致 CI 失败。

- 超过 600 行，Agent 评估文件职责、内部结构与可维护性。
- 超过 800 行，重点检查职责混杂、过度耦合和不合理的组织方式。
- 超过 1000 行，必须进行结构审查。职责清晰、内聚良好的文件可以保留。

禁止为行数机械拆分或使用 `part2`、`part3` 等仅表示顺序或容量的命名。拆分必须切实改善职责划分、维护或复用，避免引入多余抽象、间接依赖或碎片化结构。

## 本地检查

暂存改动后运行 `python3 -B .github/scripts/preflight.py`，核对暂存文件、文档链接和资源位置，并查看需要执行的测试。构建命令见[中文说明](README.zh-CN.md)。插件指南放在 [docs/plugins](docs/plugins/README.zh-CN.md)，配置放入 `config/`，夹具与对应测试一起维护。根目录 `resources/screenshots/` 只收录中英文说明均引用的截图。服务端随包提供的 Jenkins 资源放在 `server/resources/runtime/`。

## 提交与发布前的隐私检查

维护者提交、项目联系和制品登记统一使用 `community@iqu.lol`。开发分支、测试材料和未发布版本也要遵守以下要求。

- 只提交项目所需的公开内容和许可声明。示例、测试和界面占位使用虚构数据、保留域名和相对路径。排除个人联系方式、私人账号、凭据、验收账号、运行秘密、无关业务资料和非公开环境信息。
- 检查文件名、代码、注释、文档、分支与标签名、提交说明、截图、音视频、附件以及生成文件和源码映射。移除可关联真实设备、账户或网络的标识、地址、路径和元数据。配置、数据库、日志、环境快照、缓存与恢复材料只留在本机受限且被 Git 忽略的位置。
- 提交前复核暂存内容以及作者和提交者信息。公开、导出或发布前还要核对所有可达历史、分支、标签、包清单、锁文件、发布附件、制品和平台登记信息。
- 发现可疑内容立即停止提交、推送、合并和发布。先移除或脱敏，再复核全部受影响范围。反馈问题时只说明范围和处理状态，避免重现敏感内容。重写历史、删除旧仓或删除旧制品须事先获得所有者明确授权。
