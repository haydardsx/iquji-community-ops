import { fetchJson } from "@/shared/api/client";
import { type Context, free, result, tagged } from "./action-guide-context";
import { awaitUI, navigateAutomationPage } from "./automation-navigation";

export async function pluginAssetGuide({ a, pages }: Context) {
  const [kind, id, ...extra] = a.target.split(":");
  const page = (
    {
      server: "servers",
      application: "projects",
      project: "projects",
      domain: "domains",
    } as Record<string, string>
  )[kind];
  if (!page || !id || extra.length) throw Error("AUTOMATION_ARGUMENT_INVALID");
  free();
  const destination: Record<string, string> = { page, target: id };
  if (kind === "application") {
    const app = await fetchJson<{ id: string; projectId: string }>(
      `projects/applications/${encodeURIComponent(id)}`,
    );
    if (app.id !== id || !app.projectId) throw Error("AUTOMATION_OBJECT_UNAVAILABLE");
    destination.target = app.projectId;
    destination.application = id;
  }
  await navigateAutomationPage(destination, pages, free);
  await awaitUI(() => Boolean(tagged("data-ops-guide-object", id)));
  return result(tagged("data-ops-guide-object", id), "page");
}
