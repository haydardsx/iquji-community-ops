package automation

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

func (s *Service) workspaceBusiness(ctx context.Context, call Call) (any, error) {
	a := call.Args
	target := a["target"]
	invalid := errors.New("AUTOMATION_ARGUMENT_INVALID")
	var patch domain.Object
	switch call.Name {
	case "domain_dns_check":
		return s.runtime.CheckDomainDNS(ctx, target)
	case "domain_servers_set":
		var ids []string
		if json.Unmarshal([]byte(a["serverIds"]), &ids) != nil || ids == nil {
			return nil, invalid
		}
		item, err := s.runtime.UpdateObject(ctx, "domains", target, domain.Object{"serverIds": ids})
		if err != nil {
			return nil, err
		}
		return domain.Object{"id": target, "serverIds": item["serverIds"]}, nil
	case "deployment_eligibility":
		return s.runtime.ApplicationDeploymentEligibility(ctx, target, a["phase"], a["runtimeKind"], a["manager"])
	case "deployment_setup":
		patch = domain.Object{"sourceKind": a["sourceKind"], "runtimeKind": a["runtimeKind"]}
	case "deployment_services_set":
		var services []domain.Object
		if json.Unmarshal([]byte(a["services"]), &services) != nil || len(services) == 0 {
			return nil, invalid
		}
		for _, service := range services {
			if service == nil {
				return nil, invalid
			}
			if _, present := service["slotKey"]; !present {
				service["slotKey"] = domain.NewID("slot")
			}
		}
		patch = domain.Object{"services": services}
	case "deployment_runtime_set":
		patch = domain.Object{}
		for _, field := range []string{"containerConfig", "swarmRuntime", "readiness"} {
			raw, provided := a[field]
			if !provided {
				continue
			}
			var value domain.Object
			if json.Unmarshal([]byte(raw), &value) != nil || (value == nil && field != "readiness") {
				return nil, invalid
			}
			if value == nil {
				patch[field] = nil
			} else {
				patch[field] = value
			}
		}
		if manager, ok := a["manager"]; ok {
			patch["deploymentManagerServerId"] = manager
		}
		if strategy, ok := a["releaseStrategy"]; ok {
			patch["releaseStrategy"] = strategy
		}
		if value, ok := a["coexistenceConfirmed"]; ok {
			if value != "true" && value != "false" {
				return nil, invalid
			}
			patch["coexistenceConfirmed"] = value == "true"
		}
		if len(patch) == 0 {
			return nil, invalid
		}
	default:
		return nil, invalid
	}
	config, err := s.runtime.UpsertApplicationConfig(ctx, target, patch)
	if err != nil {
		return nil, err
	}
	result := domain.Object{"id": target}
	for key := range patch {
		result[key] = config[key]
	}
	return result, nil
}
