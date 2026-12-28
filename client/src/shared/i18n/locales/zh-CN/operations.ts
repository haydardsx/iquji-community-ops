export const zhCNOperations = {
  "operations.error.RELEASE_VERSION_INVALID": "无法识别当前版本，请使用正式安装包。",
  "operations.error.RELEASE_CHECK_UNAVAILABLE": "无法连接 GitHub，请检查网络或代理后重试。",
  "operations.error.RELEASE_CHECK_RATE_LIMITED": "GitHub 请求频率受限，请稍后重试。",
  "operations.error.RELEASE_RESPONSE_INVALID": "发行信息暂不可用，请稍后重试。",

  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_LOCK_BUSY":
    "原接管恢复仍持有维护锁，请等待该任务恢复并查看日志后重试。",
  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_BUDGET_EXCEEDED":
    "恢复超过两分钟维护预算。请查看任务日志，核实最终恢复结果和网关可用性。",
  "operations.error.DOMAIN_ASSET_MANAGED_IDENTITY_READ_ONLY": "网关入口的受管身份不能修改。",
  "operations.error.GATEWAY_NOT_INSTALLED": "该服务器尚未注册网关插件实例，请先安装或接管网关。",
  "operations.error.GATEWAY_INSTANCE_UNAVAILABLE":
    "网关插件实例当前不可用，请检查实例状态、健康和共享环境。",
  "operations.error.GATEWAY_CAPABILITY_NOT_IMPLEMENTED":
    "当前网关方案尚不支持所需能力，请使用支持该能力的网关方案。",
  "operations.error.JENKINS_ACCESS_LOCAL_GATEWAY_REQUIRED":
    "新的 Jenkins 访问入口必须使用当前服务器的网关插件实例。",
  "operations.error.GATEWAY_INSTANCE_CHANGED": "网关插件实例已变化，请重新检查并确认操作。",

  "operations.error.FRP_GATEWAY_SERVER_NOT_FOUND": "所选网关服务器已不存在，请重新选择。",
  "operations.error.FRPS_CONTAINER_REPLACE_FAILED":
    "替换 FRPS 容器失败，请核对服务器上的容器状态。",
  "operations.error.FRPS_CONTAINER_ACTIVATION_FAILED": "启动 FRPS 容器失败，请检查端口是否被占用。",
  "operations.error.FRPS_CONTAINER_NOT_READY": "FRPS 容器尚未就绪，请检查实例状态。",
  "operations.error.FRPS_CONTAINER_DEACTIVATION_FAILED":
    "停止 FRPS 容器失败，请检查隧道和容器状态。",
  "operations.error.FRPS_CONTAINER_CONFLICT": "检测到多个 FRPS 容器，请核对目标服务器上的容器。",
  "operations.error.FRPS_CONTAINER_PROBE_FAILED": "无法读取 FRPS 容器状态，请检查 Docker 后重试。",
  "operations.error.FRPS_CONTAINER_STATE_UNSUPPORTED": "FRPS 容器当前状态不支持此操作。",
  "operations.error.FRPS_CONTAINER_OWNERSHIP_MISMATCH":
    "同名容器不属于此 FRPS 实例，请核对服务器上的容器。",
  "operations.error.FRPS_CONTAINER_CREATE_FAILED":
    "创建 FRPS 容器失败，请检查 Docker 和端口占用情况。",
  "operations.error.FRPS_CONTAINER_POST_INSTALL_PROBE_FAILED":
    "安装后无法确认 FRPS 容器状态，请重新检查实例。",
  "operations.error.FRPS_CONTAINER_REMOVE_FAILED": "移除 FRPS 容器失败，请检查实例状态。",
  "operations.error.FRP_GATEWAY_CERTIFICATE_NOT_READY":
    "HTTPS 域名的证书尚未有效签发或未包含所选网关，请在证书插件完成签发与分发。",
  "operations.error.FRP_GATEWAY_CERTIFICATE_MISMATCH":
    "入口实际提供的证书与绑定资产不一致，请核对网关证书分发结果。",
  "operations.error.DOMAIN_CERTIFICATE_BINDING_CHANGED": "域名证书绑定已被修改，请刷新后重新选择。",
  "operations.error.DOMAIN_CERTIFICATE_BINDING_REQUIRED": "请刷新域名信息后重新绑定证书。",
  "operations.error.DOMAIN_CERTIFICATE_NOT_READY": "证书尚未有效签发或已过期，请先完成签发。",
  "operations.error.FRP_DEPENDENCY_TARGET_CHANGED":
    "穿透依赖目标已变化，请重新核对服务器和实例后提交。",
  "operations.error.FRP_DEPENDENCY_PREPARATION_FAILED":
    "穿透实例准备失败，已完成的资源已保留，请在服务器与实例中查看并重试。",
  "operations.error.PLUGIN_SHARED_ENVIRONMENT_VERSION_CONFLICT":
    "共享环境版本不符合插件要求。请在服务器的“查看依赖与维护”中核对版本和现有使用者；本次不会自动升级。",
  "operations.error.PLUGIN_ENVIRONMENT_REQUIREMENT_INVALID":
    "插件的共享环境依赖声明无效，请检查插件包中的能力名称和版本范围。",
  "operations.error.DOCKER_UNINSTALL_BLOCKED_PLUGIN":
    "仍有插件实例使用容器环境。请先在“服务器与实例”中核对业务引用。",
  "operations.error.DOCKER_UNINSTALL_BLOCKED_REMOTE_RESOURCES":
    "服务器仍有容器、服务或数据卷，不能移除 Docker。请在共享环境详情中核对现场资源。",
  "operations.error.DOCKER_UNINSTALL_REMOTE_USAGE_UNVERIFIED":
    "无法确认服务器上的容器环境使用情况，已停止卸载。请检查连接并重新探测。",
  "operations.error.PLUGIN_DRIVER_CONFIGURATION_REQUIRED":
    "插件实例已安装，但驱动尚未就绪。请在“服务器与实例”的驱动详情中完成配置。",

  "operations.error.PLUGIN_UPLOAD_TOOL_UNAVAILABLE":
    "服务器缺少 gzip 或 sha256sum，无法安全传输并校验插件。请补齐工具后重试安装。",
  "operations.error.PLUGIN_BINARY_COMPRESSION_FAILED": "插件安装文件压缩失败，请重试。",
  "operations.error.PLUGIN_INSTALL_RETRY_CONFIG_CHANGED":
    "重试安装须沿用原版本、配置和授权。请刷新实例后重新确认。",
  "operations.error.SWARM_UNINSTALL_BLOCKED_DEPLOYMENT":
    "此服务器仍有网关路由、实际部署或待清理发布代际引用，不能退出集群。",
  "operations.error.GATEWAY_DRIVER_LIFECYCLE_REQUIRED":
    "入口驱动须通过网关插件整体安装或接管，不能单独安装、重装或卸载 Traefik。已有入口和证书已保留。",
  "operations.error.SWARM_UNINSTALL_BLOCKED_PLUGIN":
    "此服务器仍有插件实例，不能退出其共享 Swarm 集群。请先处理实例及业务引用。",
  "operations.error.PLUGIN_DEPENDENCY_CYCLE": "插件存在循环依赖，请调整插件包的依赖声明。",
  "operations.error.PLUGIN_DEPENDENCY_VERSION_MISMATCH":
    "同一服务器上的插件依赖要求不同版本，请统一模板与插件包中的固定版本。",
  "operations.error.PLUGIN_PACKAGE_NOT_FOUND": "未找到所需版本的插件包，请先导入对应插件包。",
  "operations.error.APPLICATION_ASSET_CONFLICT": "目标项目中已有同名应用资产，请核对恢复冲突。",
  "operations.error.APPLICATION_ASSET_INPUT_INVALID":
    "应用资产信息无效，请检查名称、描述与项目归属。",
  "operations.error.APPLICATION_HAS_DEPLOYMENTS": "该应用仍有部署，请先移除全部部署。",
  "operations.error.APPLICATION_NAME_INVALID": "请输入有效的应用名称。",
  "operations.error.ASSET_REFERENCE_BLOCKED": "请先在引用方解除下列绑定，再重试。",
  "operations.error.SECRET_ASSET_STILL_BOUND": "请先解除服务器连接或源码凭据绑定。",
  "operations.error.APPLICATION_TEMPLATE_PROVIDER_REQUIRED":
    "请在模板中明确选择部署和所需构建能力的提供者。",
  "operations.error.PLUGIN_PACKAGE_IN_USE": "请先停止相关实例并检查依赖、引用及运行任务。",
  "operations.error.APPLICATION_PROJECT_CHANGE_REQUIRES_NO_DEPLOYMENTS":
    "该应用已有部署，不能更换所属项目。",
  "operations.error.APPLICATION_TEMPLATE_BINDING_INVALID":
    "模板绑定无效，请核对服务器角色、服务槽位、插件实例与密钥引用。",
  "operations.error.APPLICATION_TEMPLATE_CLUSTER_MISMATCH":
    "运行节点与网关必须属于所选部署集群，请重新选择服务器。",
  "operations.error.APPLICATION_TEMPLATE_CONFLICT":
    "已有相同标识的模板，请在导入预览中选择跳过或覆盖。",
  "operations.error.APPLICATION_TEMPLATE_DOCUMENT_INVALID":
    "模板文件格式无效，请导入受支持版本的模板文件。",
  "operations.error.APPLICATION_TEMPLATE_INSTANCE_NOT_READY":
    "所需插件实例尚未就绪，请检查实例状态后重试。",
  "operations.error.APPLICATION_TEMPLATE_INVALID": "模板配置无效，请检查名称、来源与服务声明。",
  "operations.error.APPLICATION_TEMPLATE_NOT_FOUND": "模板不存在或已删除，请刷新模板列表。",
  "operations.error.APPLICATION_TEMPLATE_NOT_PORTABLE":
    "模板不能包含本机服务器、实例、密钥或运行状态引用，请改为安装时绑定。",
  "operations.error.APPLICATION_TEMPLATE_PLUGINS_INVALID":
    "模板插件声明无效，请核对固定版本、角色、配置与权限。",
  "operations.error.APPLICATION_TEMPLATE_PLUGIN_CONFIG_CONFLICT":
    "同一服务器上的插件配置或权限要求不一致，请核对模板声明与已有实例。",
  "operations.error.APPLICATION_TEMPLATE_PREVIEW_CHANGED":
    "模板或安装条件已变化，请重新预览并确认。",
  "operations.error.APPLICATION_TEMPLATE_RELEASE_RECOVERY_REQUIRED":
    "上次发布结果尚未确认，请先在项目部署中恢复该次发布，再继续模板安装。",
  "operations.error.APPLICATION_TEMPLATE_RESUME_INVALID":
    "无法继续该安装记录，请核对原操作、部署和已完成步骤。",
  "operations.error.APPLICATION_TEMPLATE_ROLE_INVALID":
    "模板服务器角色不受支持，请重新选择模板声明的角色。",
  "operations.error.APPLICATION_TEMPLATE_ROLE_REQUIRED":
    "请为模板要求的每个服务器角色选择目标服务器。",
  "operations.error.APPLICATION_TEMPLATE_SERVER_NOT_READY":
    "所选服务器尚未就绪，请检查连接和模板需要的插件实例。",
  "operations.error.DEPLOYMENT_INPUT_INVALID": "部署信息无效，请检查应用归属、名称和配置。",
  "operations.preview.serverReason": "服务器「{target}」：{message}",
  "operations.preview.blocked": "发布前检查未通过，请检查部署配置后重试。",
  "operations.error.APPLICATION_DEPLOYMENT_MANAGER_REQUIRED":
    "请在「服务配置」中选择目标服务器。使用 Swarm 时，还需在「Swarm 运行配置」中选择管理节点。",
  "operations.error.APPLICATION_NOT_DEPLOYED": "尚未部署服务。",
  "operations.error.APPLICATION_REMOTE_QUERY_FAILED": "无法读取服务状态，请检查部署服务器连接。",
  "operations.error.APPLICATION_LOG_READ_FAILED": "无法读取日志，请检查日志驱动和部署服务器连接。",
  "operations.error.APPLICATION_RUNTIME_UNKNOWN": "暂时无法确认运行状态，请检查部署服务器连接。",
  "operations.error.APPLICATION_GENERATION_ACTIVE": "当前版本仍在使用，无法清理。",
  "operations.error.APPLICATION_GENERATION_NOT_FOUND": "找不到此版本，请刷新运行状态。",
  "operations.error.APPLICATION_GENERATION_OPERATION_ACTIVE": "此版本正在处理，请稍后再试。",
  "operations.error.APPLICATION_GENERATION_CLEANUP_REQUIRED":
    "请在「实际运行状态」中确认旧版本不再接收请求，再清理该版本。",
  "operations.error.APPLICATION_GENERATION_PENDING":
    "上次发布未完成，请在「实际运行状态」中继续发布或清理待发布版本。",
  "operations.error.APPLICATION_RUNTIME_CHECK_REQUIRED":
    "尚未确认远端服务状态，请检查部署服务器连接并刷新运行状态。",
  "operations.error.APPLICATION_DOCKER_SINGLE_SERVER_REQUIRED":
    "单机 Docker 只能使用一台服务器。请在「服务配置」中为所有服务选择同一台目标服务器。",
  "operations.error.APPLICATION_DEPLOYMENT_NODE_REQUIRED":
    "请在「服务配置」中为每个服务选择目标服务器并保存。",
  "operations.error.APPLICATION_SERVICE_CONFIG_INVALID":
    "请在「服务配置」中至少添加一个服务，并检查服务名称和目标服务器。",
  "operations.error.APPLICATION_SERVICE_NAME_INVALID":
    "请在「服务配置」中检查服务名称和标识的格式，确保它们各自唯一。",
  "operations.error.APPLICATION_SERVER_NOT_AVAILABLE_TO_PROJECT":
    "所选服务器对当前项目不可用，请重新选择服务器。",
  "operations.error.APPLICATION_RUNTIME_KIND_INVALID":
    "请在「部署方案」中选择单机 Docker 或 Swarm 集群。",
  "operations.error.APPLICATION_SOURCE_KIND_INVALID":
    "应用来源与来源配置不匹配，请检查「部署方案」中的应用来源。",
  "operations.error.APPLICATION_DEPLOYMENT_CONFIG_REQUIRED": "请先填写并保存部署方案。",
  "operations.error.APPLICATION_DEPLOYMENT_CONFIG_INVALID":
    "部署配置包含不支持的字段，请刷新后重新编辑。",
  "operations.error.APPLICATION_DEPLOYMENT_LOCATION_CHANGED":
    "部署位置已变化，请刷新并核对目标服务器后重试。",
  "operations.error.APPLICATION_RUNTIME_UNINSTALL_REQUIRED":
    "当前部署仍有远端运行服务。更换部署方式、迁移部署位置或删除部署前，请先卸载这些服务。",
  "operations.error.APPLICATION_CONTAINER_CONFIG_INVALID":
    "请检查「容器配置」中的端口、挂载和命令。",
  "operations.error.APPLICATION_SWARM_CONFIG_INVALID":
    "请检查部署方式及 Swarm 运行配置。单机 Docker 不支持 Swarm 参数。",
  "operations.error.APPLICATION_SWARM_NAME_INVALID": "请检查 Swarm 运行配置中的覆盖网络名称。",
  "operations.error.APPLICATION_REPLICAS_INVALID":
    "请在 Swarm 运行配置中为现有服务设置大于零的整数副本数。",
  "operations.error.APPLICATION_UPDATE_STRATEGY_INVALID":
    "请检查 Swarm 更新策略，更新顺序须为先启动新副本（start-first）。",
  "operations.error.DEPLOYMENT_MANAGER_NOT_AVAILABLE_TO_PROJECT":
    "部署管理节点不属于当前项目，请重新选择。",
  "operations.error.DEPLOYMENT_MANAGER_NOT_FOUND": "未找到部署管理节点，请重新选择。",
  "operations.error.APPLICATION_READINESS_INVALID": "请检查 HTTP 路径、端口和期望状态码。",
  "operations.error.APPLICATION_READINESS_REQUIRED": "双代发布需要服务健康检查。",
  "operations.error.APPLICATION_RELEASE_STRATEGY_INVALID": "请选择维护发布或双代发布。",
  "operations.error.APPLICATION_COEXISTENCE_INVALID": "请确认新旧版本能否并存。",
  "operations.error.APPLICATION_COEXISTENCE_REQUIRED": "请确认新旧版本能并存，且数据迁移向后兼容。",
  "operations.error.APPLICATION_CONTINUOUS_VOLUME_UNSUPPORTED": "使用持久卷时请选择维护发布。",
  "operations.error.APPLICATION_CONTINUOUS_PORT_UNSUPPORTED":
    "双代发布仅支持未映射到宿主机的 HTTP 端口。",
  "operations.error.DEPLOYMENT_MANAGER_NOT_IN_SERVICES": "管理节点必须属于当前服务所选的服务器。",
  "operations.error.DEPLOYMENT_MANAGER_REQUIRED": "请在「Swarm 运行配置」中选择管理节点。",
  "operations.error.DEPLOYMENT_MANAGER_ROLE_REQUIRED":
    "项目部署插件的集群管理能力不可用，请在服务器环境中检查集群角色。",
  "operations.error.DEPLOYMENT_MANAGER_SSH_UNAVAILABLE":
    "部署管理节点 SSH 不可用，请检查连接与密钥。",
  "operations.error.DEPLOYMENT_MANAGER_DOCKER_UNAVAILABLE":
    "项目部署插件的运行依赖不可用，请在服务器环境中检查容器环境。",
  "operations.error.DEPLOYMENT_MANAGER_SWARM_MANAGER_REQUIRED":
    "项目部署插件的集群管理能力未就绪，请在服务器环境中核验集群。",
  "operations.error.DEPLOYMENT_NAME_CONFLICT": "该应用已有同名部署，请使用其他名称。",
  "operations.error.DEPLOYMENT_NAME_INVALID": "请输入有效的部署名称。",
  "operations.error.DEPLOYMENT_NOT_FOUND": "部署不存在或已删除，请刷新后重新选择。",
  "operations.error.DEPLOYMENT_PLUGIN_BUILD_ROLE_REQUIRED":
    "请为构建服务器安装并启用具有构建角色的项目部署插件实例。",
  "operations.error.DEPLOYMENT_PLUGIN_NOT_RUNNING":
    "项目部署插件实例未运行，请在插件页面检查并启动。",
  "operations.error.DEPLOYMENT_RESTORE_INCOMPLETE":
    "备份中的部署缺少所属应用，请检查归档并重新预检。",
  "operations.error.DEPLOYMENT_SELECTION_REQUIRED": "该应用有多个部署，请明确选择要操作的部署。",
  "operations.error.DEPLOYMENT_SERVER_NOT_AVAILABLE_TO_PROJECT":
    "部署服务器不属于当前项目，请重新选择。",
  "operations.error.DEPLOYMENT_SERVER_NOT_FOUND": "部署服务器不存在，请重新选择。",
  "operations.error.DEPLOYMENT_SERVER_REQUIRED": "请在「服务配置」中选择目标服务器并保存。",
  "operations.error.DEPLOYMENT_SERVER_SSH_UNAVAILABLE": "部署服务器 SSH 不可用，请检查连接与密钥。",
  "operations.error.DEPLOYMENT_SERVER_DOCKER_UNAVAILABLE":
    "项目部署插件的运行依赖不可用，请在服务器环境中检查容器环境。",
  "operations.error.DEPLOYMENT_SERVER_SWARM_UNAVAILABLE":
    "项目部署插件的集群能力未就绪，请在服务器环境中核验成员身份。",
  "operations.action.install_application_template": "安装应用模板",
  "operations.action.deploy_application": "发布部署",
  "operations.error.SECRET_TAG_LIMIT": "最多为一个密钥选择 32 个标签。",
  "operations.error.SECRET_TAG_NOT_FOUND": "标签已删除，请刷新后重试。",
  "operations.error.SECRET_TAG_NAME_INVALID": "请输入不超过 80 字节的标签名称。",
  "operations.error.SECRET_TAG_CONFLICT": "已有同名标签，请使用其他名称。",
  "operations.error.SECRET_MATERIAL_KIND_INVALID": "密钥内容与声明的材料格式不一致。",
  "operations.action.save_secret_tag": "保存密钥标签",
  "operations.action.delete_secret_tag": "删除密钥标签",

  "operations.error.APPLICATION_CONFIGURATION_CHANGED": "应用配置已变化，请刷新后重新修改。",
  "operations.error.APPLICATION_PUBLISHED_PORT_IN_USE":
    "请先在 网关插件 清除公开映射，再删除对应端口或服务声明。",
  "operations.error.APPLICATION_PUBLISHED_PORT_INVALID": "公开端口须为 1–65535，留空取消公开。",
  "operations.action.adopt_server_deployment": "登记旧部署",
  "operations.error.DEPLOYMENT_REVISION_CONFLICT":
    "远端部署版本已变化。请在「项目部署 → 服务器部署清单」中重新识别，核对最新版本后再登记。",
  "operations.error.DEPLOYMENT_ROUTE_CONFLICT":
    "无法确认网关上的当前路由版本。请检查是否有其他路由操作正在运行，再重新识别并核对网关规则。",
  "operations.error.DEPLOYMENT_PROJECT_CONFLICT":
    "所选项目与已有部署的归属冲突。请核对项目名称、应用标识和部署集群。",
  "operations.error.DEPLOYMENT_BINDINGS_REQUIRED":
    "请在「项目部署 → 服务器部署清单」中查看待补齐项，连接对应节点并在应用配置中补齐绑定。",
  "operations.error.DEPLOYMENT_DISCOVERY_FAILED":
    "识别部署失败。请检查服务器连接，再在「项目部署 → 服务器部署清单」中重新识别。",
  "operations.error.DEPLOYMENT_INVENTORY_UNAVAILABLE":
    "无法读取 Swarm 状态。请检查服务器的 Docker 服务和 SSH 部署凭据。",
  "operations.error.DEPLOYMENT_INVENTORY_INCOMPLETE":
    "服务器返回的部署清单不完整。请核对管理节点的服务和节点清单，再重新识别。",
  "operations.error.DEPLOYMENT_INVENTORY_INVALID":
    "无法解析服务器返回的部署清单。请检查管理节点的 Docker 状态。",
  "operations.error.DEPLOYMENT_MANIFEST_INVALID":
    "部署记录格式无效。请核对原应用的服务标签与已发布配置。",
  "operations.error.DEPLOYMENT_MANIFEST_CONFLICT":
    "服务上的部署记录与预期版本不一致。请重新识别部署并核对配置差异。",
  "operations.error.DEPLOYMENT_SERVICE_UNSUPPORTED":
    "服务的标识或部署模式不支持自动登记。请核对 Swarm 服务模式和 Ops 标签。",
  "operations.error.DEPLOYMENT_ADOPTION_INVALID":
    "登记信息无效。请核对项目名称、应用名称及所选部署。",
  "operations.error.DEPLOYMENT_ADOPTION_UNAVAILABLE":
    "当前无法登记该部署。请重新识别，并在管理节点上核对应用及服务归属。",
  "operations.error.DEPLOYMENT_ADOPTION_WRITE_FAILED":
    "更新原服务的归属标签失败。请重新识别，核对各服务的标签及管理节点的写入权限。",
  "operations.error.DEPLOYMENT_ADOPTION_UNVERIFIED":
    "登记后未能核验部署归属。请重新识别，并核对原服务的项目与应用标识。",
  "operations.error.SERVER_CONNECTION_CHANGED":
    "服务器连接信息已变化。请在连接设置中重新核验 SSH 主机指纹。",
  "operations.error.SSH_HOST_KEY_TRUST_REQUIRED": "请在连接设置中核验并确认服务器的 SSH 主机指纹。",
  "operations.action.bind_jenkins_access": "绑定 Jenkins 入口",
  "operations.action.unbind_jenkins_access": "撤销 Jenkins 入口",
  "operations.publishLogs": "发布日志",
  "operations.bindingMaterialNotReady": "凭据材料尚未就绪，暂不能新增绑定",
  "operations.bindingCanUnbind": "已有服务器绑定仍可解除；材料可用后再添加新绑定。",
  "operations.waitingSlot": "等待可用执行槽位",
  "operations.waitingPredecessors": "等待 {count} 个前序操作完成",
  "operations.waitingConfirmation": "等待确认",
  "operations.logs": "日志",
  "operations.startLogs": "启动日志",
  "operations.stopLogs": "停止日志",
  "operations.historyDescription": "查看任务状态与执行日志。",
  "operations.filterStatus": "筛选操作状态",
  "operations.allStatuses": "全部状态",
  "operations.status.queued": "排队中",
  "operations.status.running": "进行中",
  "operations.status.succeeded": "成功",
  "operations.status.failed": "失败",
  "operations.status.cancelled": "已取消",
  "operations.previousPage": "上一页",
  "operations.nextPage": "下一页",
  "operations.page": "第 {page} 页 · 共 {total} 条",
  "operations.paginationLabel": "日志分页",
  "operations.paginationSummary": "显示 {start}–{end} 条，共 {total} 条",
  "operations.paginationEmpty": "共 0 条",
  "operations.historyFailed": "日志记录读取失败",
  "operations.emptyHistory": "暂无操作日志",
  "operations.emptyHistoryDescription": "任务提交后将在这里显示。",
  "operations.operationId": "操作编号",
  "operations.viewLogs": "查看日志",
  "operations.logReadFailed": "日志读取失败",
  "operations.emptyLogs": "此操作暂无执行日志。",
  "operations.waitingLogs": "任务已排队，开始执行后会持续显示日志。",
  "operations.loadMore": "加载更早日志",
  "operations.queuePosition": "队列位置：{position}",
  "operations.cancel": "取消任务",
  "operations.cancelTitle": "取消此任务？",
  "operations.cancelDescription":
    "排队中的任务将从队列移除；进行中的任务会请求停止，实际结果以日志为准。",
  "operations.cancelFailed": "取消任务失败",
  "operations.activeBuildQueue": "当前已有发布任务，新提交的任务将排队执行。",
  "operations.editorEdit": "编辑",
  "operations.editorPreview": "预览",
  "operations.editorFormat": "格式化",
  "operations.editorInvalid": "JSON 格式无效",
  "operations.action.install_docker_engine": "安装 Docker 引擎",
  "operations.action.uninstall_docker_engine": "卸载 Docker 引擎",
  "operations.action.install_docker_swarm": "加入 / 初始化 Swarm 集群",
  "operations.action.uninstall_docker_swarm": "解散 Swarm 集群或脱离集群",
  "operations.action.reconfigure_docker_swarm": "Swarm 连接维护",
  "operations.action.rebuild_docker_swarm": "备份并重建 Swarm",
  "operations.action.recover_docker_swarm_rebuild": "继续恢复 Swarm",
  "operations.action.install_traefik_gateway": "安装 Traefik 流量网关",
  "operations.action.uninstall_traefik_gateway": "卸载 Traefik 流量网关",
  "operations.action.install_frps": "安装 FRPS 穿透服务",
  "operations.action.uninstall_frps": "卸载 FRPS 穿透服务",
  "operations.action.install_jenkins": "安装 Jenkins 运行器",
  "operations.action.uninstall_jenkins": "卸载 Jenkins 运行器",
  "operations.action.install_monitoring_agent": "启用监控",
  "operations.action.uninstall_monitoring_agent": "卸载监控 Agent",
  "operations.action.request_jenkins_release": "构建并发布",
  "operations.action.start_application": "启动应用",
  "operations.action.stop_application": "停止应用",
  "operations.action.restart_application": "重启应用",
  "operations.action.uninstall_application": "卸载应用",
  "operations.action.save_gateway_route": "保存网关入口草稿",
  "operations.action.apply_gateway_route": "发布网关入口",
  "operations.action.delete_gateway_route": "删除网关入口",
  "operations.action.apply_route": "发布路由",
  "operations.action.apply_domain_redirect": "发布跳转",
  "operations.action.remove_domain_redirect": "撤销并移除",
  "operations.action.disable_route": "停用路由",
  "operations.action.delete_route": "删除路由",
  "operations.action.install_environment": "安装环境",
  "operations.action.apply_environment_config": "应用环境配置",
  "operations.action.uninstall_environment": "卸载环境",
  "operations.action.create_secret_asset": "创建凭据",
  "operations.action.rotate_secret_asset": "轮换凭据",
  "operations.action.verify_certificate": "验证证书",
  "operations.action.start_frp_tunnel": "启动隧道",
  "operations.action.stop_frp_tunnel": "停止隧道",
  "operations.action.restore_backup": "恢复备份",
  "operations.action.restore_backup_overwrite": "覆盖并恢复备份",
  "operations.error.MONITORING_AGENT_CONFIG_INVALID":
    "监控 Agent 配置无效，请核对服务器上的监控配置后重试。",
  "operations.error.MONITORING_AGENT_CONFIG_READ_FAILED":
    "无法读取监控 Agent 配置，请检查 SSH 连接和文件权限。",
  "operations.error.MONITORING_AGENT_INSTALLATION_INCOMPLETE":
    "监控 Agent 安装不完整，请先检查服务器上的现有安装。",
  "operations.error.MONITORING_AGENT_NOT_INSTALLED":
    "服务器尚未安装监控 Agent，请先点击「启用监控」。",
  "operations.error.MONITORING_AGENT_SERVER_MISMATCH":
    "Agent 的服务器身份与当前目标不一致。请核对所选服务器和 Agent 归属。",
  "operations.error.MONITORING_AGENT_REPORT_INVALID":
    "无法核验监控 Agent 的报告，请检查报告中的服务器标识和采样时间。",
  "operations.error.MONITORING_AGENT_REPORT_UNAVAILABLE":
    "读取监控 Agent 报告失败，请检查服务器上的监控服务后重试。",
  "operations.error.MONITORING_AGENT_PLATFORM_PROBE_FAILED":
    "无法识别服务器平台，请检查 SSH 连接后重新探测。",
  "operations.error.MONITORING_AGENT_PLATFORM_UNSUPPORTED":
    "服务器监控目前支持使用 systemd 的 Linux 服务器。",
  "operations.error.MONITORING_AGENT_SERVICE_CHANGE_FAILED":
    "监控服务状态变更失败，请检查服务器上的服务日志后重试。",
  "operations.error.MONITORING_AGENT_SERVICE_NOT_ACTIVE":
    "监控服务未正常运行，请检查服务器上的服务状态后重试。",
  "operations.error.MONITORING_AGENT_SERVICE_OWNERSHIP_INVALID":
    "监控服务定义与 OPS 登记不一致，请先核实服务器上的现有服务。",
  "operations.error.MONITORING_AGENT_SERVICE_PROBE_FAILED":
    "无法读取监控服务状态，请检查 SSH 连接后刷新。",
  "operations.error.MONITORING_AGENT_SERVICE_STOP_FAILED":
    "监控服务未能停止，请检查服务器上的服务日志后重试。",
  "operations.error.MONITORING_LEGACY_SERVICE_RETAINED":
    "此实例仍登记旧健康协调服务；请先在受控维护中核实并处理旧服务，再卸载服务器监控。",
  "operations.error.CERTIFICATE_ACCOUNT_NAME_INVALID": "请输入不超过 120 字节的账户名称。",
  "operations.error.CERTIFICATE_ACCOUNT_NOT_FOUND": "签发账户已删除或不可用，请刷新后重试。",
  "operations.error.CERTIFICATE_ACCOUNT_IN_USE":
    "签发账户仍被实例、模板或待处理操作引用，只能修改名称。",
  "operations.error.CERTIFICATE_ACCOUNT_NAME_CONFLICT": "已有同名签发账户，请使用其他名称。",
  "operations.action.save_certificate_account": "保存签发账户",
  "operations.action.delete_certificate_account": "删除签发账户",
  "operations.action.handover_gateway_certificates": "接管既有网关证书",
  "operations.error.CERTIFICATE_PLUGIN_NOT_RUNNING": "请先启动此服务器上的证书实例，再重新预检。",
  "operations.error.CERTIFICATE_PLUGIN_NOT_CONFIGURED": "证书实例尚未配置，请先绑定有效签发账户。",
  "operations.error.CERTIFICATE_ACCOUNT_REQUIRED":
    "请先为证书实例选择已保存的签发账户，再重新预检。",
  "operations.error.DOMAIN_SERVER_IDS_INVALID": "请选择有效的目标服务器。",
  "operations.error.DOMAIN_SERVER_NOT_FOUND": "目标服务器已不可用，请重新选择。",
  "operations.error.DOMAIN_NOT_FOUND": "找不到域名，请刷新域名列表。",
  "operations.error.SERVER_REFERENCED_BY_DOMAIN": "请先在域名资料中解除此服务器的关联。",
  "operations.error.CERTIFICATE_LOCAL_ENTRY_REQUIRED":
    "请选择与 HTTP-01 验证入口位于同一服务器的签发实例。",
  "operations.error.TRAEFIK_NETWORK_INVALID":
    "网关的专用 Docker 桥接网络存在冲突，请检查网络驱动和归属。",
  "operations.error.CERTIFICATE_DOMAIN_SERVER_REQUIRED":
    "请在域名资料中将证书覆盖的所有域名关联到当前 HTTP-01 验证服务器。",
  "operations.error.CERTIFICATE_GATEWAY_UNAVAILABLE":
    "网关不可用，请在网关实例详情检查连接与健康状态。",
  "operations.error.CERTIFICATE_SSH_UNAVAILABLE":
    "无法连接目标服务器，请在连接详情核实 SSH 后重试。",
  "operations.error.CERTIFICATE_DOMAIN_HAS_ANOTHER_OWNER":
    "证书已有其他签发负责人，请先核实归属再接管。",
  "operations.error.CERTIFICATE_ADOPTION_MATERIAL_REQUIRED":
    "原证书材料不完整或无法匹配，请核实网关上的原证书和域名。",
  "operations.error.CERTIFICATE_FINGERPRINT_MISMATCH":
    "证书指纹不一致，请检查原证书与恢复结果后再重试。",
  "operations.error.CERTIFICATE_MATERIAL_INVALID": "原证书与私钥无法匹配，请核实原材料后重新预检。",
  "operations.error.CERTIFICATE_VALIDITY_INVALID": "原证书不在有效期内，请先检查证书有效期。",
  "operations.error.CERTIFICATE_DOMAIN_MISMATCH": "原证书未覆盖登记的域名，请核实域名与证书关联。",
  "operations.error.CERTIFICATE_CAPABILITY_NOT_IMPLEMENTED":
    "当前证书实例版本不支持此能力，请先检查可用版本及升级影响。",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_MISMATCH":
    "现有证书与目标实例的签发账户不一致，请核实账户后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_REQUIRED":
    "无法确认原签发账户，请先核实网关中的 ACME 账户配置。",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_INVALID":
    "原 ACME 账户状态、注册地址或私钥不完整或无效，请核实原账户材料后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_UNSUPPORTED":
    "当前仅支持继承同一 Let's Encrypt 生产或测试目录中的原账户，请核实目标实例的签发服务配置。",
  "operations.error.CERTIFICATE_HANDOVER_ACCOUNT_CONFLICT":
    "目标实例已有其他账户，或原网关的多个账户不一致，请核实账户归属后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_CERTIFICATES_REQUIRED":
    "此服务器没有可接管的既有证书，请查看证书资产与网关关联。",
  "operations.error.CERTIFICATE_HANDOVER_SCOPE_UNSUPPORTED":
    "现有网关配置超出此接管流程支持的范围，请保留原配置并核实维护方案。",
  "operations.error.CERTIFICATE_HANDOVER_UNTRACKED_CERTIFICATE":
    "网关中存在未登记的证书，请先核实全部使用者与证书资产。",
  "operations.error.CERTIFICATE_HANDOVER_VALID_CERTIFICATE_REQUIRED":
    "既有证书尚未验证有效，请先检查证书状态。",
  "operations.error.CERTIFICATE_HANDOVER_REVISION_CHANGED":
    "预检后配置已变化，请取消本次确认并重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_REMOTE_FAILED":
    "远端接管检查失败，请查看任务日志并核实服务器连接。",
  "operations.error.CERTIFICATE_HANDOVER_BACKUP_FAILED":
    "无法完成维护备份，请检查服务器存储与权限后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_REQUIRED":
    "自动恢复未完成，请查看任务日志与保留的恢复材料，完成恢复后再继续。",
  "operations.error.CERTIFICATE_HANDOVER_ROLLED_BACK":
    "接管已回退，请查看任务日志确认恢复结果，再重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_BACKEND_UNHEALTHY":
    "应用后端不健康，请先在网关中恢复后端可用性。",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_UNHEALTHY":
    "网关健康检查未通过，请先检查网关实例。",
  "operations.error.CERTIFICATE_HANDOVER_ROUTE_UNAVAILABLE":
    "应用入口不可用，请在网关中核实路由后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_VERIFICATION_FAILED":
    "接管验证未通过，请查看任务日志及恢复结果。",
  "operations.error.CERTIFICATE_HANDOVER_CONFLICT":
    "此实例存在尚未结束的接管，请先查看并处理原任务。",
  "operations.error.CERTIFICATE_HANDOVER_INVALID": "接管材料无效，请取消本次确认并重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_NOT_READY": "接管准备未完成，请查看任务日志后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_WATCHDOG_START_FAILED":
    "回退守护无法启动，网关尚未切换。请检查服务器 systemd 支持并重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_UPDATE_FAILED":
    "网关服务参数更新失败，已尝试恢复。请查看任务恢复结果及服务器连接。",
  "operations.error.CERTIFICATE_HANDOVER_REMOTE_COMMAND_FAILED":
    "远端维护命令失败，请查看任务日志及服务器状态。",
  "operations.error.CERTIFICATE_HANDOVER_RECOVERY_RUNTIME_REQUIRED":
    "服务器缺少恢复所需工具，请补齐维护环境后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_UNMANAGED":
    "此网关未由 OPS 管理，请先核实管理归属。",
  "operations.error.CERTIFICATE_HANDOVER_OLD_OWNER_MISSING":
    "无法识别原签发负责人，请核实网关当前的签发配置。",
  "operations.error.CERTIFICATE_HANDOVER_DYNAMIC_SCOPE_UNSUPPORTED":
    "网关动态配置包含不支持自动接管的内容，请先核实维护范围。",
  "operations.error.CERTIFICATE_HANDOVER_DYNAMIC_FORMAT_UNSUPPORTED":
    "无法读取网关动态配置，请先检查配置格式。",
  "operations.error.CERTIFICATE_HANDOVER_CHALLENGE_ROUTE_UNVERIFIED":
    "HTTP-01 转发尚未验证，请先核实网关到证书实例的 challenge 路由。",
  "operations.error.CERTIFICATE_HANDOVER_BUSINESS_RESOLVER_REFERENCE":
    "业务路由仍直接引用原签发器，请先核实这些路由的迁移方案。",
  "operations.error.CERTIFICATE_HANDOVER_DEACTIVATE_FAILED":
    "无法停止新的签发负责人，请查看恢复日志并处理原接管任务。",
  "operations.error.CERTIFICATE_HANDOVER_SERVICE_REVISION_CONFLICT":
    "维护期间网关服务被修改，请查看任务日志并核实当前配置。",
  "operations.error.CERTIFICATE_HANDOVER_CHECKPOINT_CONFLICT":
    "维护检查点不一致，请先处理原接管任务及恢复结果。",
  "operations.error.CERTIFICATE_HANDOVER_DEADLINE_EXCEEDED":
    "接管超过维护预算，请查看自动恢复进度与结果。",
  "operations.error.CERTIFICATE_HANDOVER_ACTION_INVALID": "接管操作无效，请刷新页面后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_EXISTING_REGISTRATION":
    "目标实例已登记相关证书，请核实已有负责人及接管记录。",
  "operations.error.CERTIFICATE_HANDOVER_GATEWAY_NOT_RUNNING":
    "网关尚未运行，请启动并验证网关后重新预检。",
  "operations.error.CERTIFICATE_HANDOVER_OLD_OWNER_RUNNING":
    "原签发负责人仍在运行，请查看接管日志并核实切换状态。",
  "operations.error.CERTIFICATE_HANDOVER_PENDING": "证书接管尚未完成，请先查看原任务的进度。",
  "operations.error.CERTIFICATE_HANDOVER_PREFLIGHT_REQUIRED":
    "请通过证书实例中的接管入口重新预检，再确认维护。",
} as const;
