export const zhCNGatewayDriver = {
  "gatewayDriver.componentDetails": "组件与版本",
  "gatewayDriver.supported": "已支持",
  "gatewayDriver.configure": "配置完整驱动",
  "gatewayDriver.changePlan": "更换转发方案",
  "gatewayDriver.changePlanShort": "更换",
  "gatewayDriver.configurePlan": "配置转发方案",
  "gatewayDriver.configureImpact":
    "本次将核验并配置完整 Traefik 驱动；缺失时安装，已有入口、端口、证书和数据保持不变。若需修改既有静态配置，将停止并要求独立维护。",
  "gatewayDriver.installImpact":
    "安装实例时准备完整 Traefik 驱动。已有入口将先核验再接管，复用共享容器环境，不会重建既有集群。",
  "gatewayDriver.title": "网关方案",
  "gatewayDriver.description": "网关负责路由协调，入口驱动负责实际转发。",
  "gatewayDriver.singleNode": "单节点网关",
  "gatewayDriver.singleNodeHint": "使用当前服务器作为入口，通过同一 Swarm 的网络访问应用节点。",
  "gatewayDriver.cloudHint": "云负载均衡接入方案，当前版本尚未实现。",
  "gatewayDriver.extendedOptions": "扩展驱动与接入",
  "gatewayDriver.available": "可用",
  "gatewayDriver.planned": "尚未实现",
  "gatewayDriver.atomicHint":
    "驱动作为网关方案整体管理。Swarm 是共享集群依赖，不能在这里单独卸载入口组件或退出集群。",
  "gatewayDriver.runtime": "当前运行环境",
  "gatewayDriver.runtimeHint": "以下信息来自服务器探测；已安装不代表已完成网关接管。",
  "gatewayDriver.registered": "已登记实例",
  "gatewayDriver.detected": "已检测到",
  "gatewayDriver.unavailable": "未就绪",
  "gatewayDriver.unverified": "待探测",
  "gatewayDriver.adoptionHint":
    "接管会核验并复用已有入口、端口和证书。若需要修改静态配置，将停止接管并提示独立维护。",
  "gatewayDriver.installHint":
    "安装网关实例时统一准备 Traefik 驱动。已有入口会先核验，不会删除后重建。",
  "gatewayDriver.clusterRequired": "需要就绪的 Swarm 管理节点",
  "gatewayDriver.clusterRequiredHint":
    "请先核验 Docker 和 Swarm。已有集群不会被初始化或重建；集群迁移与维护需单独进行。",
  "gatewayDriver.adopt": "接管现有网关",
  "gatewayDriver.install": "安装网关实例与驱动",
  "gatewayDriver.managedHint":
    "此实例统一管理入口驱动。启停、升级与卸载由实例操作检查依赖和业务引用；卸载实例保留已有入口服务与证书资料。",
} as const;
