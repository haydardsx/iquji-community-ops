// 集群监控读取的公开记录结构，独立于已移除的旧表格页面。
export type SwarmNodeRecord = {
  id?: string;
  serverId?: string;
  serverName?: string;
  publicHost?: string;
  role?: string;
  hostname?: string;
  status?: string;
  availability?: string;
  managerStatus?: string;
  engineVersion?: string;
  clusterId?: string;
  sampledAt?: string;
  sampleStatus?: string;
  connectionMode?: "public" | "private" | "unknown";
  advertiseAddr?: string;
  managerAddress?: string;
};

export type SwarmServiceRecord = {
  id?: string;
  name?: string;
  image?: string;
  replicas?: string;
  clusterId?: string;
  sampledAt?: string;
  sampleStatus?: string;
};

export type SwarmTaskRecord = {
  id?: string;
  serviceId?: string;
  serviceName?: string;
  nodeId?: string;
  desiredState?: string;
  currentState?: string;
  image?: string;
  error?: string;
  clusterId?: string;
  sampledAt?: string;
  sampleStatus?: string;
};

export type SwarmNetworkRecord = {
  id?: string;
  name?: string;
  driver?: string;
  scope?: string;
  clusterId?: string;
  sampledAt?: string;
  sampleStatus?: string;
};
