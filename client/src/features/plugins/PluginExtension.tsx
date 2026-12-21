import { IqujiButton, IqujiTextarea } from "@iquji-community/web-component";
import { IqujiConfirmDialog } from "@iquji-community/web-component/patterns";
import { useEffect, useMemo, useRef, useState } from "react";
import type { PluginFrontend } from "@/contracts/plugins";
import { useI18n } from "@/shared/i18n";
import { useConfirmedOperation } from "@/shared/operations/use-confirmed-operation";
import { requestPluginOperation } from "./api";
import { isolatedPluginDocument, parsePluginMessage } from "./bridge";

type Pending = NonNullable<ReturnType<typeof parsePluginMessage>>;
export function PluginExtension({
  frontend,
  onClose,
}: {
  frontend: PluginFrontend;
  onClose?: () => void;
}) {
  const { t } = useI18n();
  const frame = useRef<HTMLIFrameElement>(null);
  const [session] = useState(() => crypto.randomUUID());
  const [actionsOpen, setActionsOpen] = useState(!frontend.html);
  const [pending, setPending] = useState<Pending | null>(null);
  const pendingRef = useRef(false);
  const used = useRef(new Set<string>());
  const operation = useConfirmedOperation();
  const html = useMemo(() => isolatedPluginDocument(frontend.html), [frontend.html]);
  const reply = (requestId: string, result: Record<string, unknown>) =>
    frame.current?.contentWindow?.postMessage(
      {
        type: "iquops.plugin.result",
        session,
        instanceId: frontend.instance.id,
        requestId,
        ...result,
      },
      "*",
    );
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      const request = parsePluginMessage(
        event,
        frame.current?.contentWindow ?? null,
        session,
        frontend,
      );
      if (
        !request ||
        pendingRef.current ||
        used.current.has(request.requestId) ||
        used.current.size >= 1000
      )
        return;
      used.current.add(request.requestId);
      pendingRef.current = true;
      setPending(request);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [session, frontend]);
  const clear = () => {
    setPending(null);
    pendingRef.current = false;
  };
  const confirm = async () => {
    if (!pending) return;
    try {
      const run = await operation.submit({
        action: "invoke_plugin_action",
        targetKind: "server",
        targetId: frontend.instance.serverId,
        label: pending.declaration.title,
        create: (requestKey) =>
          requestPluginOperation(
            frontend.instance.serverId,
            {
              action: "invoke_plugin_action",
              instanceId: frontend.instance.id,
              pluginAction: pending.action,
              arguments: pending.arguments,
            },
            requestKey,
          ),
      });
      reply(pending.requestId, { operationId: run.id, status: run.status });
      clear();
    } catch {
      /* 操作会话保留幂等标识，供用户重试或取消。 */
    }
  };
  return (
    <section className="ops-stack" data-ops-guide-instance={frontend.instance.id}>
      <div className="ops-row">
        <h3>{frontend.manifest.name}</h3>
        {onClose ? (
          <IqujiButton variant="secondary" disabled={operation.isPending} onClick={onClose}>
            {t("common.close")}
          </IqujiButton>
        ) : null}
      </div>
      <IqujiButton
        variant="secondary"
        aria-expanded={actionsOpen}
        onClick={() => setActionsOpen(!actionsOpen)}
      >
        {t("pluginRuntime.actions")}
      </IqujiButton>
      {actionsOpen ? (
        <div className="ops-stack">
          {frontend.manifest.actions
            .filter((action) => frontend.instance.permissions.includes(action.permission))
            .map((action) => (
              <PluginActionControl
                key={action.id}
                action={action}
                disabled={pending !== null}
                onInvoke={(args) => {
                  pendingRef.current = true;
                  setPending({
                    type: "iquops.plugin.invoke",
                    protocolVersion: 1,
                    session,
                    instanceId: frontend.instance.id,
                    requestId: crypto.randomUUID(),
                    action: action.id,
                    arguments: args,
                    declaration: action,
                  });
                }}
              />
            ))}
        </div>
      ) : null}
      {frontend.html ? (
        <iframe
          title={frontend.manifest.name}
          ref={frame}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          srcDoc={html}
          className="ops-plugin-extension-frame"
          onLoad={() =>
            frame.current?.contentWindow?.postMessage(
              {
                type: "iquops.plugin.ready",
                protocolVersion: 1,
                session,
                instanceId: frontend.instance.id,
                actions: frontend.manifest.actions
                  .filter((a) => frontend.instance.permissions.includes(a.permission))
                  .map((a) => ({ id: a.id, controlId: a.controlId })),
              },
              "*",
            )
          }
        />
      ) : null}
      <IqujiConfirmDialog
        open={pending !== null}
        title={pending?.declaration.title ?? t("plugins.invoke")}
        confirmLabel={t("common.confirm")}
        cancelLabel={t("common.cancel")}
        closeLabel={t("common.close")}
        confirmLoading={operation.isPending}
        onOpenChange={(open) => {
          if (!open && !operation.isPending) {
            void operation.cancelPending().then(() => {
              if (pending) reply(pending.requestId, { error: "cancelled" });
              clear();
            });
          }
        }}
        onConfirm={() => void confirm()}
      >
        <p>{t("plugins.actionTarget", { id: frontend.instance.id })}</p>
        <pre>{JSON.stringify(pending?.arguments, null, 2)}</pre>
      </IqujiConfirmDialog>
    </section>
  );
}

function PluginActionControl({
  action,
  disabled,
  onInvoke,
}: {
  action: PluginFrontend["manifest"]["actions"][number];
  disabled: boolean;
  onInvoke: (args: Record<string, unknown>) => void;
}) {
  const [value, setValue] = useState("{}");
  const [invalid, setInvalid] = useState(false);
  const invoke = () => {
    try {
      const args: unknown = JSON.parse(value);
      if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error();
      setInvalid(false);
      onInvoke(args as Record<string, unknown>);
    } catch {
      setInvalid(true);
    }
  };
  return (
    <label htmlFor={action.controlId}>
      {action.title}
      <IqujiTextarea
        aria-label={action.title}
        aria-invalid={invalid}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        id={action.controlId}
        data-ops-guide-field={`${action.controlId}.arguments`}
      />
      <IqujiButton
        data-ops-plugin-action={action.id}
        data-ops-guide-action={action.controlId}
        disabled={disabled}
        onClick={invoke}
      >
        {action.title}
      </IqujiButton>
    </label>
  );
}
