import { alsoInDiff } from "@/editor/lsp/lsp";
import { registerActions } from "@/platform/actions";
import { registerOverlay } from "@/workbench/contributions";
import { viewContext } from "./ipc";
import { showUsagesPopup } from "./usages";
import { UsagesPopup } from "./UsagesPopup";

export const EDITOR_WHEN = "textEditorActive && (editorFocus || !toolWindowFocus) && !embeddedEditorFocus";

export const showUsagesAction = () =>
  alsoInDiff(
    {
      id: "find.showUsages",
      title: "Show Usages",
      category: "Find",
      when: `${EDITOR_WHEN} || usagesWidenable`,
      run: () => showUsagesPopup(),
    },
    (view) => showUsagesPopup(viewContext(view)),
  );

export const registerUsagesPopup = () => registerOverlay({ id: "code-insight.usagesPopup", component: UsagesPopup });

export function activateDiffUsages(): () => void {
  const disposers = [registerUsagesPopup(), registerActions([showUsagesAction()])];
  return () => disposers.reverse().forEach((d) => d());
}
