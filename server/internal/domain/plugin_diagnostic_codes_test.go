package domain

import "testing"

func TestPluginDiagnosticsExposeStableCodesWithoutRemoteDetails(t *testing.T) {
	for _, code := range []string{"CERTIFICATE_OLD_OWNER_MAINTENANCE_REQUIRED", "CERTIFICATE_EAB_REQUIRED", "CERTIFICATE_CA_DISCONTINUED", "PLUGIN_GATEWAY_STATE_UNVERIFIED", "PLUGIN_PERMISSION_DENIED", "PLUGIN_ROLLBACK_FAILED", "GATEWAY_ROLLBACK_FAILED", "FRPS_PLUGIN_BLOCKED_REMOTE_TUNNEL"} {
		if !IsPublicDiagnosticCode(code) {
			t.Errorf("必要的用户诊断被折叠: %s", code)
		}
	}
	for _, code := range []string{"CERTIFICATE_PRIVATE_VALUE", "PLUGIN_REMOTE_SECRET", "GATEWAY_UNKNOWN_VALUE", "PLUGIN_RPC_FAILED: sensitive remote detail", "CERTIFICATE_EAB_REQUIRED\nsecret", ""} {
		if IsPublicDiagnosticCode(code) {
			t.Errorf("未知或包含远端正文的诊断不应公开: %q", code)
		}
	}
}
