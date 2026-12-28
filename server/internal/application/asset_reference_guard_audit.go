package application

import (
	"errors"
	"sort"
	"strings"

	"github.com/haydardsx/iquji-community-ops/server/internal/domain"
)

// assetReferenceGuardAudit 只读记录现有保护的实际决策。比较副本先去掉统一登记，
// 避免登记本身让旧保护和重建候选形成循环证明。所有业务保护仍照常执行。
type assetReferenceGuardAudit struct {
	Checks        []domain.Object
	Mismatches    []domain.Object
	LegacyTargets map[string]bool
	RuntimeChecks []domain.Object
}

func auditLegacyAssetGuards(state domain.State, rebuilt assetReferenceRebuildResult) assetReferenceGuardAudit {
	legacy := state
	legacy.AssetReferences = nil
	result := assetReferenceGuardAudit{
		Checks: []domain.Object{}, Mismatches: []domain.Object{},
		LegacyTargets: map[string]bool{}, RuntimeChecks: []domain.Object{},
	}
	for _, target := range assetGuardAuditTargets(state, rebuilt.References) {
		kind, id, _ := strings.Cut(target, "\x00")
		operations := []string{"delete"}
		if kind == "application" {
			operations = append(operations, "move")
		}
		for _, operation := range operations {
			codes := legacyAssetGuardCodes(legacy, kind, id)
			oldBlocked := len(codes) > 0
			candidateBlocked := referenceTargetBlocked(rebuilt.SourceReferences, kind, id)
			check := domain.Object{
				"operation": operation, "assetKind": kind, "assetId": id,
				"legacyBlocked": oldBlocked, "legacyCodes": codes,
				"rebuiltReferenceBlocked":    candidateBlocked,
				"registeredReferenceBlocked": referenceTargetBlocked(state.AssetReferences, kind, id),
				"decisionsMatch":             oldBlocked == candidateBlocked,
			}
			result.Checks = append(result.Checks, check)
			if oldBlocked {
				result.LegacyTargets[target] = true
			}
			if oldBlocked != candidateBlocked {
				result.Mismatches = append(result.Mismatches, cloneObject(check))
			}
		}
	}
	// 退出 Swarm 和卸载 FRPS 使用不同的运行事实，不能用资产删除引用代替。
	// 这里只读回现有检查，明确保留旧保护，不把它们算作已迁移的等价比较。
	for _, server := range state.Servers {
		id := stringValue(server["id"])
		if id == "" {
			continue
		}
		swarm, swarmErr := swarmUninstallReferenceImpact(legacy, id, "")
		result.RuntimeChecks = append(result.RuntimeChecks, legacyRuntimeGuardCheck("swarm.uninstall", id, swarm.Object(), swarmErr))
		frps, frpsErr := frpsUninstallImpact(legacy, id)
		result.RuntimeChecks = append(result.RuntimeChecks, legacyRuntimeGuardCheck("frps.uninstall", id, frps, frpsErr))
	}
	sort.Slice(result.RuntimeChecks, func(i, j int) bool {
		left, right := result.RuntimeChecks[i], result.RuntimeChecks[j]
		return stringValue(left["assetId"])+"\x00"+stringValue(left["operation"]) < stringValue(right["assetId"])+"\x00"+stringValue(right["operation"])
	})
	return result
}

func assetGuardAuditTargets(state domain.State, rebuilt []domain.Object) []string {
	targets := map[string]bool{}
	add := func(kind, id string) {
		if id != "" {
			targets[kind+"\x00"+id] = true
		}
	}
	for kind, assets := range map[string][]domain.Object{
		"application": state.ApplicationAssets, "project": state.Projects,
		"server": state.Servers, "domain": state.Domains, "secret_asset": state.SecretAssets,
	} {
		for _, asset := range assets {
			add(kind, stringValue(asset["id"]))
		}
	}
	for _, refs := range [][]domain.Object{state.AssetReferences, rebuilt} {
		for _, ref := range refs {
			kind := stringValue(ref["assetKind"])
			if kind == "application" || kind == "project" || kind == "server" || kind == "domain" || kind == "secret_asset" {
				add(kind, stringValue(ref["assetId"]))
			}
		}
	}
	result := make([]string, 0, len(targets))
	for key := range targets {
		result = append(result, key)
	}
	sort.Strings(result)
	return result
}

func referenceTargetBlocked(refs []domain.Object, kind, id string) bool {
	for _, ref := range refs {
		if ref["assetKind"] == kind && ref["assetId"] == id {
			return true
		}
	}
	return false
}

// legacyAssetGuardCodes 复用删除和迁移路径中的只读检查。核心资产父子关系和
// 活动任务也按现状列出，审计不会为了让结果相等而合成插件引用。
func legacyAssetGuardCodes(state domain.State, kind, id string) []string {
	codes := []string{}
	add := func(err error) {
		if err != nil {
			codes = append(codes, err.Error())
		}
	}
	switch kind {
	case "application":
		if applicationOperationActive(state, id) != nil {
			add(errors.New("APPLICATION_OPERATION_ACTIVE"))
		}
		add(checkAssetReferences(state, kind, id))
	case "project":
		if len(filterObjectsBy(state.Applications, "projectId", id)) == 0 {
			add(checkAssetReferences(state, kind, id))
		}
		add(validateConfigurationDeletion(state, "projects", id))
	case "server":
		for _, reason := range calculateServerReferenceImpact(state, id).Reasons {
			if code := stringValue(reason["code"]); code != "" {
				codes = append(codes, code)
			}
		}
	case "domain":
		add(checkAssetReferences(state, kind, id))
		add(validateDomainAssetDeletion(state, "domains", id))
	case "secret_asset":
		asset := findObject(state.SecretAssets, id)
		if code := collectSecretAssetUsage(state, id, stringValue(asset["secretRef"])).blockingCode(); code != "" {
			codes = append(codes, code)
		}
	}
	codes = uniqueStrings(codes)
	sort.Strings(codes)
	return codes
}

func legacyRuntimeGuardCheck(operation, id string, impact domain.Object, err error) domain.Object {
	code := ""
	if err != nil {
		code = err.Error()
	}
	return domain.Object{
		"operation": operation, "assetKind": "server", "assetId": id,
		"legacyBlocked": err != nil, "legacyCode": code, "impact": impact,
		"comparison": "legacy-only", "requiresLegacyGuard": true,
	}
}
