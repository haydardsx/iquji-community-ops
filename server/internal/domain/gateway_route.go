package domain

import "slices"

// 网关入口归属于服务器和应用资产，转发目标只记录用户确认的网络地址。
type GatewayRouteInput struct {
	ApplicationID   string             `json:"applicationId"`
	ApplicationName string             `json:"applicationName"`
	Name            string             `json:"name"`
	DomainIDs       []string           `json:"domainIds"`
	Rules           []GatewayRouteRule `json:"rules"`
	Upstreams       []GatewayUpstream  `json:"upstreams"`
}
type GatewayRouteRule struct {
	Path         string `json:"path"`
	PathHandling string `json:"pathHandling"`
}
type GatewayUpstream struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Protocol string `json:"protocol"`
	Address  string `json:"address"`
	Port     int    `json:"port"`
	Weight   int    `json:"weight"`
}
type GatewayRoute struct {
	GatewayRouteInput
	ID        string               `json:"id"`
	ServerID  string               `json:"serverId"`
	Status    string               `json:"status"`
	UpdatedAt string               `json:"updatedAt"`
	LastError string               `json:"lastError,omitempty"`
	Applied   GatewayRouteRevision `json:"applied,omitzero"`
	Pending   GatewayRouteRevision `json:"pending,omitzero"`
}
type GatewayRouteRevision struct {
	Domains   []Object `json:"domains,omitempty"`
	Revision  string   `json:"revision"`
	DomainIDs []string `json:"domainIds"`
}

// 编辑新草稿时，尚未撤销的远端域名仍须保留占用。
func (r GatewayRoute) ReferencedDomains() []string {
	return slices.Concat(r.DomainIDs, r.Applied.DomainIDs, r.Pending.DomainIDs)
}
