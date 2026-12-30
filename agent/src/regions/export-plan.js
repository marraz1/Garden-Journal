// Export region (AW-55, #97): "Export my plan (JSON)". Builds a file of the demo's open tasks
// that the signed-in app can import. Nothing leaves the browser: the file is made from the
// page's own state and handed to the visitor as a download. The file holds no key and no
// personal data (src/lib/care/plan-export-build.ts says what goes in).
// Region modules never import page.js or i18n.js (the build would copy a second garden
// state); ui.js passes what is needed in `deps`. Text goes in with textContent only.
import { buildPlanExport } from "../../../src/lib/care/plan-export-build";

/** `garden-care-plan-<yyyy-MM-dd>.json`, from the file's own timestamp. */
export function exportFileName(doc) {
  return `garden-care-plan-${doc.generatedAt.slice(0, 10)}.json`;
}

/**
 * Build the export from the page's state view.
 *
 * :param view: App.state.getState().
 * :param rules: The parsed care rules (for sources and species names).
 * :param locale: "en" or "lt".
 * :param now: The clock for the file's generatedAt (metadata only).
 * :return: The export document ({tasks: []} when nothing is open).
 */
export function createExport(view, rules, locale, now = new Date()) {
  return buildPlanExport({
    tasks: view.garden.tasks,
    plants: view.garden.plants,
    rules: Array.isArray(rules) ? rules : [],
    locale,
    now,
  });
}

/** Hand a JSON document to the visitor as a file download (a Blob URL, revoked afterwards). */
export function downloadJson(doc, name, env = globalThis) {
  const blob = new env.Blob([`${JSON.stringify(doc, null, 2)}\n`], { type: "application/json" });
  const url = env.URL.createObjectURL(blob);
  const link = env.document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  env.document.body.append(link);
  link.click();
  link.remove();
  env.setTimeout(() => env.URL.revokeObjectURL(url), 0);
}

/**
 * Wire the export button.
 *
 * :param button: The #export-plan button.
 * :param status: The tasks area's one live region (#tasks-status), shared with the task list.
 * :param deps: {t, plural, getView, getRules, getLocale, download, now}: from ui.js; the last
 *   two are for tests.
 */
export function wireExport(button, status, deps) {
  const say = (text) => {
    if (status.textContent !== text) status.textContent = text;
  };
  button.addEventListener("click", async () => {
    try {
      const doc = await createExport(
        deps.getView(),
        deps.getRules(),
        deps.getLocale(),
        deps.now?.() ?? new Date(),
      );
      if (doc.tasks.length === 0) {
        say(deps.t("export.empty"));
        return;
      }
      (deps.download ?? downloadJson)(doc, exportFileName(doc));
      say(deps.t("export.done", { tasks: deps.plural("plan.countTasks", doc.tasks.length) }));
    } catch {
      say(deps.t("export.failed"));
    }
  });
}
