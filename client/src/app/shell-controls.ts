import type { ViewControls } from "@/shared/desktop/automation-controls";

export function shellControls(commandOpen: boolean, openCommand: () => void): ViewControls {
  return {
    "command.open": {
      value: String(commandOpen),
      run: openCommand,
    },
  };
}
