import type { UseFormReturn } from "react-hook-form";
import { useAutomationForm } from "@/shared/desktop/automation-controls";
import { packageManagers } from "./application-source";
import type { ApplicationForm } from "./model";

export function useApplicationSourceControls(
  deploymentId: string,
  form: UseFormReturn<ApplicationForm>,
  visible: boolean,
  disabled: boolean,
  selectStep: (step: number, advanced?: boolean) => void,
  close: () => void,
  submit: () => Promise<void>,
) {
  const provider = form.watch("source.provider");
  const setters: Record<string, (value: string) => void> = {};
  const values: Record<string, string> = { "source.provider": provider };
  const bind = (
    name: string,
    step: number,
    value: string,
    assign: (input: string) => void,
    advanced = false,
  ) => {
    values[name] = value;
    setters[name] = (input) => {
      if (disabled) throw Error("AUTOMATION_TARGET_UNAVAILABLE");
      selectStep(step, advanced);
      assign(input);
    };
  };
  const field = (
    key:
      | "source.repositoryUrl"
      | "source.ref"
      | "source.authSecretRef"
      | "source.sourcePath"
      | "source.jenkinsfilePath"
      | "source.registryMirrorUrl"
      | "source.image"
      | "source.baseImage"
      | "source.packageName"
      | "source.version"
      | "source.command.text"
      | "buildServerId"
      | "registry.repository"
      | "registry.username"
      | "registry.secretRef",
    step: number,
    advanced = false,
  ) =>
    bind(
      key,
      step,
      form.watch(key),
      (input) => {
        form.setValue(key, input, { shouldDirty: true, shouldValidate: true });
      },
      advanced,
    );
  if (provider === "git") {
    field("source.repositoryUrl", 1);
    field("source.ref", 1);
    bind("source.refType", 1, form.watch("source.refType"), (input) => {
      if (input !== "branch" && input !== "tag" && input !== "commit")
        throw Error("AUTOMATION_FIELD_INVALID");
      form.setValue("source.refType", input, { shouldDirty: true });
    });
    field("buildServerId", 2);
    field("source.authSecretRef", 3);
    field("source.sourcePath", 3, true);
    field("source.jenkinsfilePath", 3, true);
    field("source.registryMirrorUrl", 3, true);
    bind(
      "registry.mode",
      3,
      form.watch("registry.mode"),
      (input) => {
        if (input !== "enabled" && input !== "disabled") throw Error("AUTOMATION_FIELD_INVALID");
        form.setValue("registry.mode", input, { shouldDirty: true });
      },
      true,
    );
    field("registry.repository", 3, true);
    field("registry.username", 3, true);
    field("registry.secretRef", 3, true);
  } else if (provider === "image") {
    field("source.image", 1);
    field("source.registryMirrorUrl", 1, true);
  } else {
    bind("source.packageManager", 1, form.watch("source.packageManager"), (input) => {
      const manager = packageManagers.find((item) => item === input);
      if (!manager) throw Error("AUTOMATION_FIELD_INVALID");
      form.setValue("source.packageManager", manager, { shouldDirty: true });
    });
    field("source.packageName", 1);
    field("source.version", 1);
    field("source.baseImage", 2);
    field("source.command.text", 3);
  }
  useAutomationForm("application.source", visible, deploymentId, values, setters, close, submit);
}
