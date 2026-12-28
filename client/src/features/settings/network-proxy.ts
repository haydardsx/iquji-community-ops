import { invoke } from "@tauri-apps/api/core";

export type NetworkProxyMode = "direct" | "system" | "manual";
export type NetworkCredentialAction = "keep" | "replace" | "clear";

export type NetworkProxySettings = {
  mode: NetworkProxyMode;
  url: string | null;
  hasCredentials: boolean;
};

export type NetworkProxyDraft = {
  mode: NetworkProxyMode;
  url: string;
  hasCredentials: boolean;
  credentialAction: NetworkCredentialAction;
  username: string;
  password: string;
};

export function proxyDraft(settings?: NetworkProxySettings): NetworkProxyDraft {
  return {
    mode: settings?.mode ?? "direct",
    url: settings?.url ?? "",
    hasCredentials: settings?.hasCredentials ?? false,
    credentialAction: "keep",
    username: "",
    password: "",
  };
}

export type SaveNetworkProxySettings = {
  mode: NetworkProxyMode;
  url: string | null;
  credentials: {
    action: NetworkCredentialAction;
    username?: string;
    password?: string;
  };
};

export function proxySaveInput(draft: NetworkProxyDraft): SaveNetworkProxySettings {
  const manual = draft.mode === "manual";
  const action = manual ? draft.credentialAction : "keep";
  return {
    mode: draft.mode,
    url: manual ? draft.url.trim() : null,
    credentials:
      action === "replace"
        ? { action, username: draft.username, password: draft.password }
        : { action },
  };
}

export function desktopProxySettingsAvailable(): boolean {
  type TauriWindow = Window & { __TAURI_INTERNALS__?: { invoke?: unknown } };
  return (
    typeof window !== "undefined" &&
    typeof (window as TauriWindow).__TAURI_INTERNALS__?.invoke === "function"
  );
}

export function readNetworkProxySettings(): Promise<NetworkProxySettings> {
  return invoke<NetworkProxySettings>("network_proxy_settings");
}

export function saveNetworkProxySettings(
  input: SaveNetworkProxySettings,
): Promise<NetworkProxySettings> {
  return invoke<NetworkProxySettings>("save_network_proxy_settings", { input });
}
