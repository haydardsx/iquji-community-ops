export const zhCNMonitoringRebind = {
  "operations.error.MONITORING_REBIND_COMMIT_UNCERTAIN":
    "数据库提交结果尚无法确认。请保留原操作 ID，恢复连接后查看该操作和 Agent 身份，避免重复安装。",
  "monitoringRebind.recover": "恢复并重试",
  "monitoringRebind.recoveryImpact":
    "上次重绑定尚未恢复。确认后先恢复原配置并重新核验，再继续同一 Agent 的重绑定；原操作和历史记录保留。",

  "monitoringRebind.title": "重绑定历史 Agent",
  "monitoringRebind.description":
    "选择原服务器记录已不存在的 Agent，核实当前服务器上的配置、服务与现场报告后，保留原安装身份和监控历史。",
  "monitoringRebind.source": "历史 Agent",
  "monitoringRebind.none": "当前没有可重绑定的历史 Agent，或目标服务器已有真实安装。",
  "monitoringRebind.check": "核验身份",
  "monitoringRebind.confirm": "确认重绑定",
  "monitoringRebind.oldIdentity": "原服务器身份",
  "monitoringRebind.newIdentity": "当前服务器身份",
  "monitoringRebind.fingerprint": "已信任的 SSH 指纹",
  "monitoringRebind.impact":
    "仅修改 Agent 的服务器身份并重启当前运行的 Agent；历史样本同步归属当前服务器。认证材料、端口、二进制、服务定义和安装时间保持不变。",
  "monitoringRebind.failed": "Agent 身份核验或重绑定未完成",
  "operations.action.rebind_monitoring_agent": "重绑定监控 Agent",
  "operations.error.MONITORING_REBIND_IDENTITY_INVALID":
    "原服务器仍存在或历史身份不符合重绑定条件。请核对原 Agent 和当前服务器。",
  "operations.error.MONITORING_REBIND_OWNER_CONFLICT":
    "历史 Agent 已有其他管理者。请先核对插件实例和身份归属。",
  "operations.error.MONITORING_REBIND_TARGET_INSTALLED":
    "目标服务器已有真实 Agent 安装。请查看其详情。",
  "operations.error.MONITORING_REBIND_INPUT_INVALID": "请先选择历史 Agent 并完成身份核验。",
  "operations.error.MONITORING_REBIND_CHANGED": "Agent 配置或服务器身份已变化。请重新核验后确认。",
  "operations.error.MONITORING_REBIND_POLL_ACTIVE": "监控采集仍在进行，请稍后重新核验并重试。",
  "operations.error.MONITORING_REBIND_LIVE_REPORT_REQUIRED":
    "需要原 Agent 正在运行且能返回现场报告。请检查服务器连接和 Agent 服务。",
  "operations.error.MONITORING_REBIND_EVIDENCE_INVALID":
    "无法完整核验 Agent 配置、二进制和服务定义，请检查服务器连接与文件权限。",
  "operations.error.MONITORING_REBIND_RECOVERY_REQUIRED":
    "原配置尚未成功恢复。请保留操作记录，并指定原操作 ID 重试恢复。",
  "operations.error.MONITORING_REBIND_RECOVERY_INVALID":
    "恢复操作与当前 Agent 或服务器不一致，请核对原操作 ID 和预检修订。",
} as const;
