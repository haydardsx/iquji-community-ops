/** 只有普通入口默认展示首台服务器。失效的深链不能把操作目标悄悄换成另一台。 */
export function resolveSelectedServer<T extends { id: string }>(
  servers: readonly T[] | undefined,
  serverId?: string,
) {
  return serverId ? servers?.find((server) => server.id === serverId) : servers?.[0];
}
