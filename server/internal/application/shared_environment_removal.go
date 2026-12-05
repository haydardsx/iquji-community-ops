package application

// 本地没有引用不能证明没有外部业务。卸载前只读核对运行和停止容器、卷及集群身份。
func dockerRemovalReadinessScript() string {
	return `set -e
command -v docker >/dev/null 2>&1 || { printf 'DOCKER_UNINSTALL_REMOTE_USAGE_UNVERIFIED\n'; exit 7; }
docker info >/dev/null 2>&1 || { printf 'DOCKER_UNINSTALL_REMOTE_USAGE_UNVERIFIED\n'; exit 7; }
containers=$(docker ps -aq) || exit 7
volumes=$(docker volume ls -q) || exit 7
swarm=$(docker info --format '{{.Swarm.LocalNodeState}}') || exit 7
if [ -n "$containers" ] || [ -n "$volumes" ]; then
  printf 'DOCKER_UNINSTALL_BLOCKED_REMOTE_RESOURCES\n'; exit 7
fi
if [ "$swarm" != inactive ]; then
  printf 'DOCKER_UNINSTALL_BLOCKED_SWARM\n'; exit 7
fi`
}
