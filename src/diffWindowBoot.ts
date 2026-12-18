import type { ComponentType } from "react";
import { activateDiffLsp } from "./editor/lsp";
import { activateDiffUsages } from "./features/code-insight/diffUsages";
import { registerSearchPopups } from "./features/search/popups";
import { installLocaleSync } from "./features/app/locale";
import { installMenuBridge } from "./features/app/menuBridge";
import { installTouchBar } from "./features/app/touchBar";
import { trackRuntimeSettings } from "./features/settings/runtime";
import { activate as vcs } from "./features/vcs";
import { activateDiffWindow, DiffWindow } from "./features/vcs/DiffWindow";
import { activate as vim } from "./features/vim";
import { installKeyboardDispatcher } from "./platform/keymap";
import { initProjectRoots } from "./platform/projectRoots";
import { activateList } from "./windowBoot";

/**
 * Diff window of project window `parent`: one file's diff, with Git and its own
 * documents but no workbench.
 */
export function bootDiffWindow(parent: string): ComponentType {
  activateList("diff window", [
    ["locale", installLocaleSync],
    ["settings", trackRuntimeSettings],
    ["vim", vim],
    ["projectRoots", initProjectRoots],
    ["menu", installMenuBridge],
    ["touchBar", installTouchBar],
    ["lsp", activateDiffLsp],
    ["usages", activateDiffUsages],
    ["search", registerSearchPopups],
    ["vcs", vcs],
    ["diff", () => activateDiffWindow(parent)],
  ]);
  installKeyboardDispatcher();
  return DiffWindow;
}
