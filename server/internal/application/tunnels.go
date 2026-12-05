package application

import (
	"context"
	"errors"
	"regexp"
	"sort"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

const (
	frpTunnelStatusPendingConfirmation = domain.FrpTunnelStatusPendingConfirmation
	frpTunnelStatusStarting            = domain.FrpTunnelStatusStarting
	frpTunnelStatusRunning             = domain.FrpTunnelStatusRunning
	frpTunnelStatusStopping            = domain.FrpTunnelStatusStopping
	frpTunnelStatusStopped             = domain.FrpTunnelStatusStopped
	frpTunnelStatusFailed              = domain.FrpTunnelStatusFailed
	frpTunnelStatusCleanupRequired     = domain.FrpTunnelStatusCleanupRequired
	frpTunnelStatusCancelled           = domain.FrpTunnelStatusCancelled
)

var frpTunnelMappingNamePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,62}$`)

type FrpTunnelExecutor interface {
	StartFrpTunnel(ctx context.Context, input FrpTunnelExecutionInput) error
	StopFrpTunnel(ctx context.Context, input FrpTunnelExecutionInput) error
	CleanupFrpTunnel(ctx context.Context, input FrpTunnelExecutionInput) error
}

type FrpTunnelExecutionInput struct {
	GatewayServer       domain.Object
	GatewayCertificates map[string]string
	GatewaySSHKey       string
	CertResolver        string
	proxyURL            string
	Run                 domain.FrpTunnelRun
	Server              domain.Object
	SSHKey              string
	Token               string
	FrpcPath            string
	FrpcDNSServer       string
	StateDir            string
	RepositoryRoot      string
	TraefikNetwork      string
	TraefikHTTPPort     int
	TraefikHTTPSPort    int
	LogStep             func(source string, phase string, level string, message string)
	OnFrpcExit          func()
}

type frpTunnelDraft struct {
	GatewayServerID string
	PrepareFrps     bool
	Name            string
	ServerID        string
	FrpsBindPort    int
	Mappings        []domain.FrpTunnelMapping
}

func (r *Runtime) ListFrpTunnels(ctx context.Context) (map[string]any, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	counts, err := r.Store.ListFrpProbeHitCounts(ctx)
	if err != nil {
		return nil, err
	}
	items := make([]domain.Object, 0, len(state.FrpTunnels))
	for _, tunnel := range state.FrpTunnels {
		items = append(items, r.publicFrpTunnel(tunnel, state, counts[tunnel.ID]))
	}
	sort.SliceStable(items, func(i, j int) bool {
		return publicTunnelSortTime(items[i]) > publicTunnelSortTime(items[j])
	})
	return page(items), nil
}

func (r *Runtime) GetFrpTunnel(ctx context.Context, id string) (domain.Object, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	tunnel := domain.FindFrpTunnel(state.FrpTunnels, id)
	if tunnel == nil {
		return nil, errors.New("FRP_TUNNEL_NOT_FOUND")
	}
	hitCount, err := r.Store.FrpProbeHitCount(ctx, id)
	if err != nil {
		return nil, err
	}
	return r.publicFrpTunnel(*tunnel, state, hitCount), nil
}

func (r *Runtime) ListFrpTunnelRuns(ctx context.Context, tunnelID string, pageNumber int, pageSize int) (map[string]any, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	if domain.FindFrpTunnel(state.FrpTunnels, tunnelID) == nil {
		return nil, errors.New("FRP_TUNNEL_NOT_FOUND")
	}
	if pageNumber <= 0 {
		pageNumber = 1
	}
	if pageSize <= 0 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}
	runs := domain.FrpTunnelRunsFor(state.FrpTunnelRuns, tunnelID)
	total := len(runs)
	start := min((pageNumber-1)*pageSize, total)
	end := min(start+pageSize, total)
	items := make([]domain.Object, 0, end-start)
	for _, run := range runs[start:end] {
		items = append(items, publicFrpTunnelRun(run))
	}
	return map[string]any{"items": items, "page": pageNumber, "pageSize": pageSize, "total": total}, nil
}

func (r *Runtime) PreviewFrpTunnel(ctx context.Context, input domain.FrpTunnelInput) (map[string]any, error) {
	return r.PreviewFrpTunnelFor(ctx, "", input)
}

// PreviewFrpTunnelFor 在编辑既有隧道时排除自身名称，避免把当前隧道判成重名。
func (r *Runtime) PreviewFrpTunnelFor(ctx context.Context, tunnelID string, input domain.FrpTunnelInput) (map[string]any, error) {
	draft, validationErrors := normalizeFrpTunnelRequest(input, r.Config.FrpProbeHost, r.Config.FrpProbePort)
	return r.previewFrpTunnelDraft(ctx, draft, tunnelID, validationErrors)
}

func (r *Runtime) previewFrpTunnelDraft(ctx context.Context, draft frpTunnelDraft, exceptTunnelID string, validationErrors []string) (map[string]any, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	server := findObject(state.Servers, draft.ServerID)
	blocked := append([]string{}, validationErrors...)
	preparation, preparationErr := tunnelFrpsPreparation(state, draft.ServerID, draft.PrepareFrps)
	if preparationErr != nil {
		blocked = append(blocked, preparationErr.Error())
	}
	blocked = append(blocked, frpTunnelAssetBlockers(state, draft.Mappings)...)
	if _, err := frpGatewayCertificates(state, draft.ServerID, draft.GatewayServerID, draft.Mappings); err != nil {
		blocked = append(blocked, err.Error())
	}
	if err := validateFrpGatewayTarget(state, draft.ServerID, draft.GatewayServerID, draft.Mappings); err != nil {
		blocked = append(blocked, err.Error())
	}
	if err := frpsPluginTunnelGuard(state, draft.ServerID); err != nil {
		blocked = append(blocked, err.Error())
	}
	if server == nil {
		blocked = append(blocked, "SERVER_NOT_FOUND")
	} else {
		if stringValue(server["publicHost"]) == "" {
			blocked = append(blocked, "SERVER_PUBLIC_HOST_REQUIRED")
		}
		if _, ok := r.serverSSHSecretMaterial(ctx, state, server); !ok {
			blocked = append(blocked, "SERVER_SSH_SECRET_MATERIAL_REQUIRED")
		}
	}
	if duplicateTunnelName(state.FrpTunnels, draft.ServerID, draft.Name, exceptTunnelID) {
		blocked = append(blocked, "FRP_TUNNEL_NAME_DUPLICATE")
	}
	if active := domain.ActiveFrpTunnelRunForServer(state.FrpTunnelRuns, draft.ServerID, ""); active != nil {
		blocked = append(blocked, "SERVER_ALREADY_HAS_ACTIVE_FRP_TUNNEL")
	}
	readiness := []runtimeReadinessCheck{}
	if len(blocked) == 0 {
		if _, system := r.FrpExecutor.(*SystemFrpTunnelExecutor); system {
			_, err := executableFrpcPath(FrpTunnelExecutionInput{FrpcPath: r.Config.FrpcPath})
			readiness = append(readiness, runtimeReadinessCheck{
				Code: stableErrorCode(err, "FRPC_BINARY_READY"), Target: domain.Resource("frp_client", "frpc", "FRPC"),
				Passed: err == nil, Summary: "检查本机 FRPC 运行程序", Details: domain.Object{"capability": "frpc"},
			})
		}
		readiness = append(readiness, previewLocalTunnelPorts(ctx, draft.Mappings)...)
	}
	if len(blocked) == 0 && server != nil {
		gatewayID := domain.FrpGatewayServerID(draft.ServerID, draft.GatewayServerID, draft.Mappings)
		readiness = append(readiness, r.previewRemoteTunnelRuntime(ctx, server, gatewayID == draft.ServerID)...)
		if gatewayID != "" && gatewayID != draft.ServerID {
			readiness = append(readiness, r.previewSeparateFrpGateway(ctx, state, draft)...)
		}
	}
	if preparation != nil {
		for i := range readiness {
			if readiness[i].Code == "FRPS_NOT_INSTALLED" {
				readiness[i].Passed = true
				readiness[i].Code = "FRPS_INSTALL_PLANNED"
				readiness[i].Summary = "确认后安装穿透实例，复用服务器共享环境"
			}
		}
	}
	endpoints := []string{}
	if server != nil {
		for _, mapping := range draft.Mappings {
			if publicURL := r.frpTunnelPublicURL(frpPublicMappingServer(state, server, draft.GatewayServerID, mapping), mapping); publicURL != "" {
				endpoints = append(endpoints, publicURL)
			}
		}
	}
	subject := resourceRef("server", draft.ServerID, draft.ServerID)
	if server != nil {
		subject.Name = firstNonEmptyString(stringValue(server["name"]), draft.ServerID)
	}
	builder := domain.NewCheckReportBuilder(domain.CheckKindPreview, subject)
	for _, reason := range uniqueStrings(blocked) {
		builder.Blocker(reason)
	}
	addRuntimeReadinessChecks(builder, readiness, "preview")
	if len(blocked) == 0 && runtimeReadinessAllPassed(readiness) {
		builder.Impact(domain.ResourceActionCreate, resourceRef("frp_tunnel_run", "frp_tunnel_preview", draft.Name), 1, domain.CheckSeverityInfo, "START_FRP_TUNNEL")
	}
	report := builder.Report()
	payload := map[string]any{
		"endpoints":   endpoints,
		"request":     publicFrpTunnelDraft(draft),
		"prepareFrps": preparation != nil,
	}
	if server != nil {
		payload["server"] = tunnelServerSummary(server)
	}
	return processResponse(report, "tunnelPreview", payload), nil
}

func (r *Runtime) CreateFrpTunnel(ctx context.Context, input domain.FrpTunnelInput) (map[string]any, error) {
	if existing, err := r.reuseFrpTunnelCreation(ctx, input.ServerID); existing != nil || err != nil {
		return existing, err
	}
	draft, validationErrors := normalizeFrpTunnelRequest(input, r.Config.FrpProbeHost, r.Config.FrpProbePort)
	preview, err := r.previewFrpTunnelDraft(ctx, draft, "", validationErrors)
	if err != nil {
		return nil, err
	}
	if !processDecisionAllowed(preview["process"]) {
		return nil, errors.New("FRP_TUNNEL_PREVIEW_BLOCKED:" + strings.Join(processBlockers(preview["process"]), ","))
	}
	now := domain.Now()
	tunnel := domain.FrpTunnel{
		ID:              domain.NewID("tun"),
		Name:            draft.Name,
		ServerID:        draft.ServerID,
		GatewayServerID: draft.GatewayServerID,
		FrpsBindPort:    draft.FrpsBindPort,
		Mappings:        cloneFrpTunnelMappings(draft.Mappings),
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	run, task, err := r.createFrpTunnelRun(ctx, &tunnel, true, draft.PrepareFrps)
	if err != nil {
		return nil, err
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"tunnel": r.publicFrpTunnel(tunnel, state, 0),
		"run":    publicFrpTunnelRun(run),
		"task":   domain.TaskResponse(task),
	}, nil
}

func (r *Runtime) StartFrpTunnel(ctx context.Context, tunnelID string) (map[string]any, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	tunnel := domain.FindFrpTunnel(state.FrpTunnels, tunnelID)
	if tunnel == nil {
		return nil, errors.New("FRP_TUNNEL_NOT_FOUND")
	}
	draft := frpTunnelDraft{Name: tunnel.Name, ServerID: tunnel.ServerID, GatewayServerID: tunnel.GatewayServerID, FrpsBindPort: tunnel.FrpsBindPort, Mappings: cloneFrpTunnelMappings(tunnel.Mappings)}
	preview, err := r.previewFrpTunnelDraft(ctx, draft, tunnel.ID, nil)
	if err != nil {
		return nil, err
	}
	if !processDecisionAllowed(preview["process"]) {
		return nil, errors.New("FRP_TUNNEL_PREVIEW_BLOCKED:" + strings.Join(processBlockers(preview["process"]), ","))
	}
	run, task, err := r.createFrpTunnelRun(ctx, tunnel, false)
	if err != nil {
		return nil, err
	}
	state, err = r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	hitCount, err := r.Store.FrpProbeHitCount(ctx, tunnel.ID)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"tunnel": r.publicFrpTunnel(*tunnel, state, hitCount),
		"run":    publicFrpTunnelRun(run),
		"task":   domain.TaskResponse(task),
	}, nil
}

func (r *Runtime) createFrpTunnelRun(ctx context.Context, tunnel *domain.FrpTunnel, createTunnel bool, prepareFrps ...bool) (domain.FrpTunnelRun, domain.Task, error) {
	if tunnel == nil {
		return domain.FrpTunnelRun{}, domain.Task{}, errors.New("FRP_TUNNEL_NOT_FOUND")
	}
	now := domain.Now()
	runID := domain.NewID("tunrun")
	tokenSecretRef := "secret_" + domain.NewID("frp")
	run := domain.FrpTunnelRun{
		ID:              runID,
		TunnelID:        tunnel.ID,
		ServerID:        tunnel.ServerID,
		GatewayServerID: domain.FrpGatewayServerID(tunnel.ServerID, tunnel.GatewayServerID, tunnel.Mappings),
		Status:          frpTunnelStatusPendingConfirmation,
		FrpsBindPort:    tunnel.FrpsBindPort,
		FrpsImage:       r.Config.FrpsImage,
		FrpVersion:      r.Config.FrpVersion,
		Mappings:        cloneFrpTunnelMappings(tunnel.Mappings),
		TokenSecretRef:  tokenSecretRef,
		ContainerName:   frpTunnelContainerName(runID),
		RemoteDir:       frpTunnelRemoteDir(runID),
		ManagedFrps:     true,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	task := newTask(string(domain.TaskActionStartFrpTunnel), "frp_tunnel_run", run.ID, tunnel.Name, map[string]any{
		"tunnelId":        tunnel.ID,
		"serverId":        tunnel.ServerID,
		"gatewayServerId": run.GatewayServerID,
		"mappingCount":    len(tunnel.Mappings),
	})
	run.StartOperationRunID = task.ID
	materials := map[string]string{}
	err := r.Store.MutateStateWithSecretMaterials(ctx, materials, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			if existing := domain.FindFrpTunnelRun(state.FrpTunnelRuns, task.TargetID); existing != nil {
				run = *existing
				if saved := domain.FindFrpTunnel(state.FrpTunnels, run.TunnelID); saved != nil {
					*tunnel = *saved
				}
			}
			return err
		}
		if findObject(state.Servers, tunnel.ServerID) == nil {
			return errors.New("SERVER_NOT_FOUND")
		}
		if len(prepareFrps) > 0 && prepareFrps[0] {
			step, err := tunnelFrpsPreparation(*state, tunnel.ServerID, true)
			if err != nil {
				return err
			}
			if step != nil {
				step["instanceId"] = domain.NewID("plugin")
				task.Payload["prepareFrps"] = step
			}
		}
		if err := frpsPluginTunnelGuard(*state, tunnel.ServerID); err != nil {
			return err
		}
		if err := validateFrpGatewayBinding(*state, tunnel.ServerID, tunnel.GatewayServerID, tunnel.Mappings); err != nil {
			return err
		}
		if reasons := frpTunnelAssetBlockers(*state, tunnel.Mappings); len(reasons) > 0 {
			return errors.New("FRP_TUNNEL_PREVIEW_BLOCKED:" + strings.Join(reasons, ","))
		}
		if createTunnel {
			if domain.FindFrpTunnel(state.FrpTunnels, tunnel.ID) != nil {
				return errors.New("FRP_TUNNEL_ALREADY_EXISTS")
			}
			if duplicateTunnelName(state.FrpTunnels, tunnel.ServerID, tunnel.Name, "") {
				return errors.New("FRP_TUNNEL_NAME_DUPLICATE")
			}
			state.FrpTunnels = append(state.FrpTunnels, *tunnel)
		} else {
			current := domain.FindFrpTunnel(state.FrpTunnels, tunnel.ID)
			if current == nil {
				return errors.New("FRP_TUNNEL_NOT_FOUND")
			}
			if current.UpdatedAt != tunnel.UpdatedAt {
				return errors.New("FRP_TUNNEL_CHANGED")
			}
		}
		if domain.ActiveFrpTunnelRunForServer(state.FrpTunnelRuns, tunnel.ServerID, "") != nil {
			return errors.New("SERVER_ALREADY_HAS_ACTIVE_FRP_TUNNEL")
		}
		state.FrpTunnelRuns = append(state.FrpTunnelRuns, run)
		materials[tokenSecretRef] = domain.NewID("frp_token")
		return enqueueTaskRequest(ctx, state, &task)
	})
	return run, task, err
}

func (r *Runtime) UpdateFrpTunnel(ctx context.Context, id string, input domain.FrpTunnelInput) (domain.Object, error) {
	draft, validationErrors := normalizeFrpTunnelRequest(input, r.Config.FrpProbeHost, r.Config.FrpProbePort)
	if len(validationErrors) > 0 {
		return nil, errors.New("FRP_TUNNEL_INVALID:" + strings.Join(validationErrors, ","))
	}
	var updated domain.FrpTunnel
	err := r.Store.MutateState(ctx, func(state *domain.State) error {
		if reasons := frpTunnelAssetBlockers(*state, draft.Mappings); len(reasons) > 0 {
			return errors.New("FRP_TUNNEL_INVALID:" + strings.Join(reasons, ","))
		}
		if frpTunnelHasBlockingRun(state.FrpTunnelRuns, id) {
			return errors.New("FRP_TUNNEL_NOT_EDITABLE")
		}
		if findObject(state.Servers, draft.ServerID) == nil {
			return errors.New("SERVER_NOT_FOUND")
		}
		if err := validateFrpGatewayBinding(*state, draft.ServerID, draft.GatewayServerID, draft.Mappings); err != nil {
			return err
		}
		if duplicateTunnelName(state.FrpTunnels, draft.ServerID, draft.Name, id) {
			return errors.New("FRP_TUNNEL_NAME_DUPLICATE")
		}
		for index := range state.FrpTunnels {
			if state.FrpTunnels[index].ID != id {
				continue
			}
			state.FrpTunnels[index].Name = draft.Name
			state.FrpTunnels[index].ServerID = draft.ServerID
			state.FrpTunnels[index].GatewayServerID = draft.GatewayServerID
			state.FrpTunnels[index].FrpsBindPort = draft.FrpsBindPort
			state.FrpTunnels[index].Mappings = cloneFrpTunnelMappings(draft.Mappings)
			state.FrpTunnels[index].UpdatedAt = domain.Now()
			updated = state.FrpTunnels[index]
			state.OperationLogs = append(state.OperationLogs, newOperationLog("update_frp_tunnel", "frp_tunnel", id, "succeeded", "已更新穿透配置", ""))
			return nil
		}
		return errors.New("FRP_TUNNEL_NOT_FOUND")
	})
	if err != nil {
		return nil, err
	}
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return nil, err
	}
	hitCount, err := r.Store.FrpProbeHitCount(ctx, id)
	if err != nil {
		return nil, err
	}
	return r.publicFrpTunnel(updated, state, hitCount), nil
}

func (r *Runtime) StopFrpTunnel(ctx context.Context, tunnelID string) (domain.Task, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return domain.Task{}, err
	}
	tunnel := domain.FindFrpTunnel(state.FrpTunnels, tunnelID)
	if tunnel == nil {
		return domain.Task{}, errors.New("FRP_TUNNEL_NOT_FOUND")
	}
	run := latestActiveFrpTunnelRun(state.FrpTunnelRuns, tunnelID)
	if run == nil || !run.Status.NeedsCleanup() || run.Status == frpTunnelStatusStopping {
		return domain.Task{}, errors.New("FRP_TUNNEL_NOT_STOPPABLE")
	}
	task := newTask(string(domain.TaskActionStopFrpTunnel), "frp_tunnel_run", run.ID, tunnel.Name, map[string]any{
		"tunnelId":        tunnel.ID,
		"serverId":        run.ServerID,
		"gatewayServerId": domain.FrpGatewayServerID(run.ServerID, run.GatewayServerID, run.Mappings),
	})
	err = r.Store.MutateState(ctx, func(state *domain.State) error {
		if reused, err := reuseTaskRequest(ctx, *state, &task); reused || err != nil {
			return err
		}
		current := domain.FindFrpTunnelRun(state.FrpTunnelRuns, run.ID)
		if current == nil || !current.Status.NeedsCleanup() || current.Status == frpTunnelStatusStopping {
			return errors.New("FRP_TUNNEL_NOT_STOPPABLE")
		}
		return enqueueTaskRequest(ctx, state, &task)
	})
	return task, err
}

func (r *Runtime) DeleteFrpTunnel(ctx context.Context, tunnelID string) (domain.Task, error) {
	state, err := r.Store.LoadState(ctx)
	if err != nil {
		return domain.Task{}, err
	}
	tunnel := domain.FindFrpTunnel(state.FrpTunnels, tunnelID)
	if tunnel == nil {
		return domain.Task{}, errors.New("FRP_TUNNEL_NOT_FOUND")
	}
	if frpTunnelHasBlockingRun(state.FrpTunnelRuns, tunnelID) {
		return domain.Task{}, errors.New("FRP_TUNNEL_NOT_DELETABLE")
	}
	return r.CreateTask(ctx, string(domain.TaskActionDeleteFrpTunnel), "frp_tunnel", tunnelID, tunnel.Name, map[string]any{"serverId": tunnel.ServerID})
}

func (r *Runtime) serverSSHSecretMaterial(ctx context.Context, state domain.State, server domain.Object) (string, bool) {
	for _, assetID := range objectStringSlice(server["secretAssetIds"]) {
		asset := findObject(state.SecretAssets, assetID)
		if !secretMaterialCompatible(asset, "ssh_key") {
			continue
		}
		material, err := r.Store.GetSecretMaterial(ctx, stringValue(asset["secretRef"]))
		if err == nil && material != "" {
			return material, true
		}
	}
	return "", false
}
