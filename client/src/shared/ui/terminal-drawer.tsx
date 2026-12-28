import { IqujiButton, IqujiDrawer } from "@iquji-community/web-component";
import { IqujiTerminal } from "@iquji-community/web-terminal";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ApplicationRuntime, Server } from "@/contracts/types";
import { testServerConnection, trustServerConnection } from "@/features/servers/connection-api";
import { errorMessage, fetchJson } from "@/shared/api/client";
import { useI18n } from "@/shared/i18n";
import { OpsIcon } from "./ops-icon";
import { RecordSnippet } from "./record-snippet";
import { connectTerminal } from "./terminal-connection";
import "./terminal-drawer.css";

type Ticket = { ticket: string; serverId: string };
type Target = { id: string; kind: "application" | "server"; taskId?: string };
type Identity = { fingerprint: string; trusted: boolean; previousFingerprint: string };
const issue = (target: Target, signal?: AbortSignal) =>
  fetchJson<Ticket>("servers/terminal-tickets", { method: "POST", body: target, signal });

function TerminalConnection({ id, kind, taskId, retry }: Target & { retry: () => void }) {
  const { t } = useI18n();
  const [identity, setIdentity] = useState<{ serverId: string; host: Identity }>();
  const [ticket, setTicket] = useState<string>();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const target = { id, kind, taskId };
    setTicket(undefined);
    setIdentity(undefined);
    setStatus("");
    void (async () => {
      const entry = await issue(target, controller.signal);
      const host = await testServerConnection(entry.serverId);
      if (controller.signal.aborted) return;
      if (host.trusted) setTicket(entry.ticket);
      else setIdentity({ serverId: entry.serverId, host });
    })().catch((err) => {
      if (!controller.signal.aborted) setStatus(errorMessage(err, t));
    });
    return () => controller.abort();
  }, [id, kind, taskId, t]);
  const trust = async () => {
    if (!identity) return;
    setBusy(true);
    try {
      await trustServerConnection(identity.serverId, identity.host.fingerprint);
      retry();
    } catch (err) {
      setStatus(errorMessage(err, t));
    } finally {
      setBusy(false);
    }
  };
  const fail = useCallback(() => setStatus(t("terminal.failed")), [t]);
  const connect = useMemo(
    () =>
      ticket
        ? connectTerminal(
            ticket,
            (event) => {
              const code =
                event.reason || (event.code === 1000 ? "" : "TERMINAL_CONNECTION_FAILED");
              setStatus(code ? errorMessage(new Error(code), t) : t("terminal.ended"));
            },
            fail,
          )
        : undefined,
    [ticket, t, fail],
  );
  return (
    <div className="ops-stack">
      {identity && !identity.host.trusted && (
        <div className="ops-stack">
          <p>{identity.host.previousFingerprint ? t("terminal.changed") : t("terminal.verify")}</p>
          <code>{identity.host.fingerprint}</code>
          {!identity.host.previousFingerprint && (
            <IqujiButton disabled={busy} onClick={() => void trust()}>
              {t("terminal.trust")}
            </IqujiButton>
          )}
        </div>
      )}
      {connect && (
        <IqujiTerminal
          label={t(kind === "server" ? "terminal.server" : "terminal.container")}
          connect={connect}
          onError={fail}
        />
      )}
      {!ticket && !identity && !status && <span role="status">{t("terminal.connecting")}</span>}
      {status && (
        <div role="status" className="ops-row">
          {status}
          <IqujiButton variant="secondary" onClick={retry}>
            {t("common.retry")}
          </IqujiButton>
        </div>
      )}
    </div>
  );
}

export interface TerminalDrawerProps {
  id: string;
  kind: Target["kind"];
  name: string;
  runtime?: ApplicationRuntime;
  servers?: Server[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function TerminalDrawer({
  id,
  kind,
  name,
  runtime,
  servers,
  open,
  onOpenChange,
}: TerminalDrawerProps) {
  const { t } = useI18n();
  const [attempt, setAttempt] = useState(0);
  const [taskId, setTaskId] = useState<string>();
  const tasks = (runtime?.services ?? []).flatMap((service) =>
    service.tasks
      .filter((task) => task.status === "running")
      .map((task) => ({
        id: task.id,
        serviceName: service.serviceName,
        serverName: servers?.find((s) => s.id === task.serverId)?.name,
        nodeId: task.nodeId,
      })),
  );

  const singleTaskId = tasks.length === 1 ? tasks[0]?.id : undefined;
  useEffect(() => {
    if (open) {
      setTaskId(singleTaskId);
    }
  }, [open, singleTaskId]);

  const title = t(kind === "server" ? "terminal.server" : "terminal.container");

  if (!open) return null;

  return (
    <IqujiDrawer
      open
      title={title}
      description={name}
      closeLabel={t("common.close")}
      onOpenChange={onOpenChange}
    >
      {kind === "server" || taskId ? (
        <TerminalConnection
          key={`${taskId ?? id}-${attempt}`}
          kind={kind}
          id={id}
          taskId={taskId}
          retry={() => setAttempt((n) => n + 1)}
        />
      ) : (
        <div className="ops-flat-list">
          {tasks.length ? (
            tasks.map((task) => (
              <div key={task.id} className="ops-flat-row ops-terminal-target">
                <div className="ops-terminal-target__identity">
                  <RecordSnippet
                    inline
                    value={task.serviceName}
                    label={t("projects.serviceName")}
                  />
                  <span className="ops-terminal-target__meta">
                    {task.serverName || (
                      <RecordSnippet
                        inline
                        value={task.nodeId}
                        label={t("monitoring.nodeIdentifier")}
                        truncateLength={12}
                      />
                    )}
                    <RecordSnippet
                      inline
                      alwaysCopy
                      value={task.id}
                      label={t("servers.taskId")}
                      truncateLength={12}
                    />
                  </span>
                </div>
                <IqujiButton
                  compact
                  variant="secondary"
                  iconStart={<OpsIcon decorative name="terminal" size={14} />}
                  aria-label={`${title} · ${task.serviceName} · ${task.id}`}
                  onClick={() => setTaskId(task.id)}
                >
                  {title}
                </IqujiButton>
              </div>
            ))
          ) : (
            <span>
              {runtime?.unavailableReason
                ? errorMessage(new Error(runtime.unavailableReason), t)
                : t("terminal.empty")}
            </span>
          )}
        </div>
      )}
    </IqujiDrawer>
  );
}
