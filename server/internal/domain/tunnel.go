package domain

import "sort"

type FrpTunnelStatus string

const (
	FrpTunnelStatusPendingConfirmation FrpTunnelStatus = "pending_confirmation"
	FrpTunnelStatusStarting            FrpTunnelStatus = "starting"
	FrpTunnelStatusRunning             FrpTunnelStatus = "running"
	FrpTunnelStatusStopping            FrpTunnelStatus = "stopping"
	FrpTunnelStatusStopped             FrpTunnelStatus = "stopped"
	FrpTunnelStatusFailed              FrpTunnelStatus = "failed"
	FrpTunnelStatusCleanupRequired     FrpTunnelStatus = "cleanup_required"
	FrpTunnelStatusCancelled           FrpTunnelStatus = "cancelled"
)

type FrpTunnelMappingTarget string

const (
	FrpTunnelMappingTargetLocalService FrpTunnelMappingTarget = "local_service"
	FrpTunnelMappingTargetHTTPProbe    FrpTunnelMappingTarget = "http_probe"
)

type FrpTunnelMapping struct {
	Name             string                 `json:"name"`
	TargetType       FrpTunnelMappingTarget `json:"targetType"`
	LocalHost        string                 `json:"localHost"`
	LocalPort        int                    `json:"localPort"`
	FrpsProxyPort    int                    `json:"frpsProxyPort"`
	PublicDomain     string                 `json:"publicDomain,omitempty"`
	PublicPathPrefix string                 `json:"publicPathPrefix"`
	Entrypoint       string                 `json:"entrypoint"`
	PublicScheme     string                 `json:"publicScheme"`
}

type FrpTunnelMappingInput struct {
	TargetType       FrpTunnelMappingTarget `json:"targetType"`
	Name             string                 `json:"name"`
	LocalHost        string                 `json:"localHost,omitempty"`
	LocalPort        int                    `json:"localPort,omitempty"`
	FrpsProxyPort    int                    `json:"frpsProxyPort"`
	PublicDomain     string                 `json:"publicDomain,omitempty"`
	PublicPathPrefix string                 `json:"publicPathPrefix,omitempty"`
	Entrypoint       string                 `json:"entrypoint,omitempty"`
	PublicScheme     string                 `json:"publicScheme,omitempty"`
}

type FrpTunnelInput struct {
	GatewayServerID string                  `json:"gatewayServerId,omitempty"`
	PrepareFrps     bool                    `json:"prepareFrps,omitempty"`
	Name            string                  `json:"name"`
	ServerID        string                  `json:"serverId"`
	FrpsBindPort    int                     `json:"frpsBindPort,omitempty"`
	Mappings        []FrpTunnelMappingInput `json:"mappings"`
}

type FrpTunnel struct {
	GatewayServerID string             `json:"gatewayServerId,omitempty"`
	ID              string             `json:"id"`
	Name            string             `json:"name"`
	ServerID        string             `json:"serverId"`
	FrpsBindPort    int                `json:"frpsBindPort"`
	Mappings        []FrpTunnelMapping `json:"mappings"`
	CreatedAt       string             `json:"createdAt"`
	UpdatedAt       string             `json:"updatedAt"`
}

type FrpTunnelRun struct {
	GatewayServerID string             `json:"gatewayServerId,omitempty"`
	ID              string             `json:"id"`
	TunnelID        string             `json:"tunnelId"`
	ServerID        string             `json:"serverId"`
	Status          FrpTunnelStatus    `json:"status"`
	FrpsBindPort    int                `json:"frpsBindPort"`
	Mappings        []FrpTunnelMapping `json:"mappings"`
	TokenSecretRef  string             `json:"tokenSecretRef,omitempty"`

	RemoteDir string `json:"remoteDir"`

	StartOperationRunID string `json:"startOperationRunId,omitempty"`
	StopOperationRunID  string `json:"stopOperationRunId,omitempty"`
	ErrorSummary        string `json:"errorSummary,omitempty"`
	StartedAt           string `json:"startedAt,omitempty"`
	StoppedAt           string `json:"stoppedAt,omitempty"`
	FailedAt            string `json:"failedAt,omitempty"`
	LastVerifiedAt      string `json:"lastVerifiedAt,omitempty"`
	CreatedAt           string `json:"createdAt"`
	UpdatedAt           string `json:"updatedAt"`
}

type FrpProbeHit struct {
	Event       string `json:"event"`
	Source      string `json:"source"`
	Level       string `json:"level"`
	Message     string `json:"message"`
	Timestamp   string `json:"timestamp"`
	ID          string `json:"id"`
	TunnelID    string `json:"tunnelId"`
	RunID       string `json:"runId"`
	MappingName string `json:"mappingName"`
	Method      string `json:"method"`
	Host        string `json:"host,omitempty"`
	Path        string `json:"path"`
	RawQuery    string `json:"rawQuery,omitempty"`
	RemoteAddr  string `json:"remoteAddr"`
	UserAgent   string `json:"userAgent,omitempty"`
	ReceivedAt  string `json:"receivedAt"`
}

func (status FrpTunnelStatus) IsActive() bool {
	switch status {
	case FrpTunnelStatusPendingConfirmation, FrpTunnelStatusStarting, FrpTunnelStatusRunning, FrpTunnelStatusStopping, FrpTunnelStatusCleanupRequired:
		return true
	default:
		return false
	}
}

func (status FrpTunnelStatus) NeedsCleanup() bool {
	switch status {
	case FrpTunnelStatusStarting, FrpTunnelStatusRunning, FrpTunnelStatusStopping, FrpTunnelStatusCleanupRequired:
		return true
	default:
		return false
	}
}

func FindFrpTunnel(items []FrpTunnel, id string) *FrpTunnel {
	for index := range items {
		if items[index].ID == id {
			return &items[index]
		}
	}
	return nil
}

func FindFrpTunnelRun(items []FrpTunnelRun, id string) *FrpTunnelRun {
	for index := range items {
		if items[index].ID == id {
			return &items[index]
		}
	}
	return nil
}

func FrpTunnelRunsFor(items []FrpTunnelRun, tunnelID string) []FrpTunnelRun {
	result := make([]FrpTunnelRun, 0)
	for _, run := range items {
		if run.TunnelID == tunnelID {
			result = append(result, run)
		}
	}
	sort.SliceStable(result, func(i, j int) bool {
		return result[i].CreatedAt > result[j].CreatedAt
	})
	return result
}

func LatestFrpTunnelRun(items []FrpTunnelRun, tunnelID string) *FrpTunnelRun {
	runs := FrpTunnelRunsFor(items, tunnelID)
	if len(runs) == 0 {
		return nil
	}
	return &runs[0]
}

func ActiveFrpTunnelRunForServer(items []FrpTunnelRun, serverID string, exceptRunID string) *FrpTunnelRun {
	for index := range items {
		run := &items[index]
		if run.ID != exceptRunID && run.ServerID == serverID && run.Status.IsActive() {
			return run
		}
	}
	return nil
}

// FrpGatewayServerID 在域名映射未指定网关时选择本机，直连映射不占用网关。
func FrpGatewayServerID(serverID, gatewayServerID string, mappings []FrpTunnelMapping) string {
	for _, mapping := range mappings {
		if mapping.PublicDomain != "" {
			if gatewayServerID != "" {
				return gatewayServerID
			}
			return serverID
		}
	}
	return ""
}
