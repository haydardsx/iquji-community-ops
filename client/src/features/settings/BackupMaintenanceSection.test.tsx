import { IqujiNotificationProvider, IqujiOverlayProvider } from "@iquji-community/web-component";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import { OperationActivityProvider } from "@/shared/operations/activity";
import { OperationTrackerProvider } from "@/shared/operations/operation-tracker";
import { renderToStaticMarkup } from "@/test/render";
import type { BackupPreview, RestorePreview } from "./api";
import { BackupExportDrawer } from "./BackupExportDrawer";
import { BackupExportOptions } from "./BackupExportOptions";
import { BackupMaintenanceSection } from "./BackupMaintenanceSection";
import { BackupRestoreDrawer } from "./BackupRestoreDrawer";
import { BackupRestoreOptions, BackupRestoreReview } from "./BackupRestoreSteps";
import { BackupRestoreUpload } from "./BackupRestoreUpload";
import { BackupExportReview } from "./BackupReview";
import {
  formatDependencySummary,
  formatRecordCountLabel,
  formatScopeLabel,
  resetClientAfterFactoryReset,
} from "./backup-maintenance-format";
import { DataMaintenanceDialog } from "./DataMaintenanceDialog";

vi.mock("@iquji-community/web-component", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    IqujiDialog: ({
      open,
      size,
      title,
      headerActions,
      children,
      actions,
    }: {
      open: boolean;
      size?: string;
      title?: ReactNode;
      headerActions?: ReactNode;
      children?: ReactNode;
      actions?: ReactNode;
    }) =>
      open ? (
        <div data-testid="iquji-dialog" data-size={size}>
          <header>
            <h2>{title}</h2>
            {headerActions}
          </header>
          <div>{children}</div>
          <div>{actions}</div>
        </div>
      ) : null,
  };
});

function renderWithProviders(children: ReactNode, locale: "zh-CN" | "en-US" = "zh-CN") {
  const queryClient = new QueryClient();
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <IqujiOverlayProvider>
        <IqujiNotificationProvider closeLabel="关闭通知">
          <OperationActivityProvider>
            <OperationTrackerProvider>{children}</OperationTrackerProvider>
          </OperationActivityProvider>
        </IqujiNotificationProvider>
      </IqujiOverlayProvider>
    </QueryClientProvider>,
    locale,
  );
}

it("备份与数据维护主页以两张归档卡片和两行维护操作打开分步对话框", () => {
  const html = renderWithProviders(<BackupMaintenanceSection />, "zh-CN");
  expect(html).toContain(">备份与数据维护</h1>");
  expect(html).toContain("备份与恢复");
  expect(html.match(/<article\b/gu)).toHaveLength(2);
  expect(html).toMatch(/\.iquops-backup.*导出备份.*完整配置归档.*aria-label="导出备份"/u);
  expect(html).toMatch(/核验恢复.*导入恢复.*导入前自动校验.*aria-label="导入恢复"/u);
  expect(html).toContain("本地数据维护");
  expect(html.match(/aria-haspopup="dialog"/gu)).toHaveLength(4);
  expect(html).toContain("清空运行与操作日志");
  expect(html).toContain("清空日志");
  expect(html).toContain("出厂重置");
  // 主视图不应平铺输入口令框或选择文件占位键名
  expect(html).not.toContain("ops-backup-export-passphrase");
  expect(html).not.toContain("backup.selectFilePlaceholder");
  expect(html).not.toContain(">日志<");
});

it("备份与数据维护主界面支持英文词条", () => {
  const html = renderWithProviders(<BackupMaintenanceSection />, "en-US");
  expect(html).toContain(">Backup &amp; Maintenance</h1>");
  expect(html).toContain("Export backup");
  expect(html).toContain("Restore from backup");
  expect(html).toContain("Verified restore");
  expect(html).toContain("Local Data Maintenance");
});

function expectStackedSections(html: string) {
  expect(html).not.toContain("ops-backup-columns");
  expect(html).toContain('</section><section class="ops-restore-section">');
}

it("导出首步在标准中号弹窗中纵向展示范围与附加选项，预览后才能下载", () => {
  const html = renderWithProviders(<BackupExportDrawer onClose={vi.fn()} open />);
  expect(html).toContain('data-size="md"');
  expect(html).toMatch(/<header>.*EXPORT.*ops-maintenance-steps.*核对归档.*<\/header>/u);
  expectStackedSections(html);
  expect(html).toContain("PROJECTS &amp; APPS");
  expect(html).toContain("标准脱敏归档");
  expect(html).toContain("已选 5 项范围");
  expect(html).toMatch(/归档格式.*加密模式.*依赖补全/u);
  expect(html).toContain('aria-label="导出步骤"');
  expect(html).toMatch(/导出选项.*<button[^>]*disabled[^>]*>.*核对归档/u);
  expect(html).toMatch(/01.*导出范围.*项目与应用.*FRP 隧道.*02.*附加选项/u);
  expect(html).toContain("包含凭据明文");
  expect(html).toContain("包含历史日志");
  expect(html).toMatch(/取消.*下一步：生成预览/u);
  expect(html).not.toContain("选择导出范围并预览后下载归档文件");
  expect(html).not.toContain("下载归档");
  expect(html).not.toContain("ops-backup-export-passphrase");
});

it("开启凭据明文后在选项中输入口令，按字符检查长度", () => {
  const options = {
    requestedScopes: ["projects" as const],
    includeSensitiveData: true,
    includeLogsAndAudit: false,
  };
  const renderOptions = (passphrase: string) =>
    renderWithProviders(
      <BackupExportOptions
        options={options}
        passphrase={passphrase}
        busy={false}
        onChange={vi.fn()}
        onPassphraseChange={vi.fn()}
      />,
    );
  const short = renderOptions("示例验证字符甲乙丙丁🌏");
  expect(short).toContain('id="ops-backup-export-passphrase"');
  expect(short).toContain('type="password"');
  expect(short).toContain('aria-invalid="true"');
  expect(short).toContain("11 / 12");
  expect(short).toContain("口令加密");
  expect(renderOptions("示例验证字符甲乙丙丁戊🌏")).toContain('data-ready="true"');
});

it("导出的英文步骤与按钮使用对应词条", () => {
  const html = renderWithProviders(<BackupExportDrawer onClose={vi.fn()} open />, "en-US");
  expect(html).toMatch(/Export options.*Review archive.*Next: Preview/u);
});

it("恢复与维护确认在标题栏显示同款步骤条", () => {
  const restoreHtml = renderWithProviders(<BackupRestoreDrawer onClose={vi.fn()} open />);
  expect(restoreHtml).toMatch(/<header>.*从备份恢复.*ops-maintenance-steps.*<\/header>/u);
  expect(restoreHtml).toContain("选择文件");

  const dialogHtml = renderWithProviders(
    <DataMaintenanceDialog action="clear_logs" onClose={vi.fn()} />,
  );
  expect(dialogHtml).toMatch(/<header>.*清空本地日志.*ops-maintenance-steps.*<\/header>/u);
  expect(dialogHtml).toContain("核对影响");
  expect(dialogHtml).not.toContain("ops-maintenance-notice");
});

it("恢复首步在标准中号弹窗中只显示文件与口令，未选择文件时无法继续", () => {
  const html = renderWithProviders(<BackupRestoreDrawer onClose={vi.fn()} open />);
  expect(html).toContain('data-size="md"');
  expect(html).toContain("RESTORE");
  expect(html).toMatch(/选择文件.*恢复选项.*核验执行/u);
  expect(html).toContain('accept=".iquops-backup,.iquops"');
  expect(html).toContain("拖入归档文件");
  expect(html).toContain('aria-label="选择备份文件"');
  expect(html).toContain('type="password"');
  expect(html).toContain('aria-controls="ops-backup-restore-passphrase"');
  expect(html).toMatch(/或点击选择.*解密口令/u);
  expectStackedSections(html);
  expect(html).not.toMatch(
    /解析与校验|结构与完整性校验|范围与冲突策略|远端资源保护|ops-backup-specs/u,
  );
  expect(html).not.toMatch(/ops-maintenance-hint|请选择 \.iquops-backup/u);
  expect(html).not.toMatch(/ops-restore-passphrase-note|ops-backup-note/u);
  expect(html).toMatch(/取消.*<button[^>]*disabled[^>]*>.*下一步：解析文件/u);
  expect(html).not.toContain("开始恢复");
});

it("选中文件后仅在选择区展示文件信息，支持重选与移除", () => {
  const html = renderWithProviders(
    <BackupRestoreUpload
      file={new File(["demo"], "example.iquops-backup")}
      passphrase=""
      disabled={false}
      onFileChange={vi.fn()}
      onPassphraseChange={vi.fn()}
    />,
    "en-US",
  );
  expect(html).toContain("example.iquops-backup");
  expect(html).toContain("4 B · Ready to verify");
  expect(html).toContain("Reselect");
  expect(html).toContain("Remove");
  expect(html).not.toContain("Drop an archive");
  expectStackedSections(html);
  expect(html).not.toMatch(/ops-restore-passphrase-note|ops-backup-note/u);
});

const manifest: BackupPreview["manifest"] = {
  applicationVersion: "1.0.0",
  schemaVersion: "2",
  requestedScopes: ["projects"],
  effectiveScopes: ["projects", "servers"],
  recordCounts: { projects: 2, servers: 4, domains: 0 },
  includesSensitiveData: false,
  includesLogsAndAudit: false,
  dependencyReasons: [],
  payloadSha256: "example",
  createdAt: "2026-01-02T03:04:05Z",
};

const archive: BackupPreview = {
  manifest,
  previewDigest: "example",
  availableScopes: manifest.effectiveScopes,
  warnings: [],
  blockers: [],
};

const restore: RestorePreview = {
  ...archive,
  uploadId: "example",
  stateDigest: "example",
  selectedScopes: ["servers"],
  dependencyReasons: [],
  conflicts: [],
  missingSecretRefs: [],
};

it("导出使用维护统计网格，仅显示非零项，空结果使用导出文案", () => {
  const html = renderWithProviders(<BackupExportReview preview={archive} />);
  expect(html).toMatch(/导出预览.*应用版本.*1.0.0.*包含范围.*项目与应用.*服务器/u);
  expect(html).toMatch(
    /ops-maintenance-counts.*导出数量统计.*2 项.*<dt>项目<.*<dd>2<.*<dt>服务器<.*<dd>4</u,
  );
  expect(html).not.toContain("<dt>域名");
  const empty = renderWithProviders(
    <BackupExportReview preview={{ ...archive, manifest: { ...manifest, recordCounts: {} } }} />,
  );
  expect(empty).toContain("所选范围中没有可导出的记录");
  expect(empty).not.toContain("清除");
});

it("恢复选项只提供归档实际可用的范围与日志，默认展示两种冲突策略", () => {
  const render = (logs: boolean) =>
    renderWithProviders(
      <BackupRestoreOptions
        manifest={{ ...manifest, includesLogsAndAudit: logs }}
        filename="example.iquops-backup"
        selected={["servers"]}
        busy={false}
        includeLogs={logs}
        policy="abort_on_conflict"
        onScopesChange={vi.fn()}
        onLogsChange={vi.fn()}
        onPolicyChange={vi.fn()}
      />,
    );
  const html = render(false);
  expectStackedSections(html);
  expect(html).toMatch(/example.iquops-backup.*导出时间.*恢复范围.*1 \/ 2.*项目与应用.*服务器/u);
  expect(html).not.toContain("域名与证书");
  expect(html).toMatch(/冲突处理.*遇到冲突时停止.*覆盖现有冲突记录/u);
  expect(html.match(/type="radio"/gu)).toHaveLength(2);
  expect(html).not.toContain("恢复历史日志");
  expect(render(true)).toContain("恢复历史日志");
});

it("核验使用预检返回的实际恢复范围，按冲突与阻断状态呈现结果", () => {
  const render = (patch: Partial<RestorePreview>, error?: string) =>
    renderWithProviders(
      <BackupRestoreReview
        preview={{ ...restore, ...patch }}
        filename="example.iquops-backup"
        includeLogs={false}
        policy="abort_on_conflict"
        error={error}
      />,
    );
  const pass = render({});
  expect(pass).toMatch(
    /核验通过.*example.iquops-backup.*冲突处理.*遇到冲突时停止.*将恢复的范围.*1 项.*服务器/u,
  );
  expect(pass).not.toContain("项目与应用");
  const warning = render({ missingSecretRefs: ["example-ref"] });
  expect(warning).toMatch(/data-verification="warning".*缺失凭据材料.*example-ref/u);
  expect(warning).not.toContain("核验通过");
  const blocked = render({
    blockers: ["RESTORE_CONFLICTS_PRESENT"],
    conflicts: [
      {
        id: "1",
        kind: "server",
        sourceId: "s1",
        naturalKey: "example.org",
        reasonCodes: [],
        summary: "同名服务器",
      },
    ],
  });
  expect(blocked).toMatch(/data-verification="blocked".*暂时无法恢复.*同名服务器.*example.org/u);
  const failed = render({}, "恢复请求失败");
  expect(failed).toContain("恢复请求失败");
  expect(failed).not.toContain("核验通过");
});

it("格式化辅助函数可正确翻译业务域、统计字段和依赖关系", () => {
  const mockT = ((key: string) => key) as unknown as (key: string) => string;
  expect(formatScopeLabel("projects", mockT)).toBe("backup.scopeProjects");
  expect(formatRecordCountLabel("secretMaterials", mockT)).toBe("backup.countSecretMaterials");
  const depText = formatDependencySummary(
    {
      scope: "servers",
      requiredByScope: "projects",
      resource: { kind: "server", id: "srv-1", name: "prod-node" },
      reason: "PROJECT_SERVER_REFERENCE",
    },
    mockT,
  );
  expect(depText).toContain("backup.scopeProjects → backup.scopeServers");
  expect(depText).toContain("prod-node：backup.depReasonProjectServer");
});

it("出厂重置前端清理函数清空本地 UI 偏好键与查询缓存", () => {
  const removed: string[] = [];
  vi.stubGlobal("window", {
    localStorage: {
      removeItem: (key: string) => {
        removed.push(key);
      },
    },
  });
  const queryClient = new QueryClient();
  const clearSpy = vi.spyOn(queryClient, "clear");

  try {
    resetClientAfterFactoryReset(queryClient);
    expect(removed).toEqual([
      "iquops.theme",
      "iquops.themePreset",
      "iquops.language",
      "iquops.sidebarCollapsed",
      "iquops.homeLayout",
    ]);
    expect(clearSpy).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
