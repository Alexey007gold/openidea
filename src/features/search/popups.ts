import { EditorView } from "@codemirror/view";
import { activeEditor } from "@/editor/api";
import { registerActions } from "@/platform/actions";
import { tx } from "@/platform/i18n";
import { lazyWhen } from "@/ui";
import { onSearchCategoriesChanged, registerOverlay, searchCategories } from "@/workbench/contributions";
import { useBookmarkPopups } from "./bookmarks/store";
import { hideSearchEverywhere, showSearchEverywhere, useSearchEverywhere } from "./everywhere/store";
import { ScopesDialogOverlay } from "./find/ScopesDialog";
import { hideFindPopup, parseFindArg, showFindPopup, useFindPopup } from "./find/store";
import { cycleSwitcher, hideRecentPopup, showRecentPopup, useRecentPopup } from "./recent/store";
import { useFileStructurePopup } from "./structure/popupStore";

const MAX_QUERY = 200;

/** `text` as a search query: one line, not too long. */
const queryOf = (text: string): string | null =>
  text && text.length <= MAX_QUERY && !/[\r\n]/.test(text) ? text : null;

/** Text selected on the page outside an editor, such as in an agent's reply. */
function pageSelectionText(): string | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed) return null;
  const node = selection.anchorNode;
  const element = node instanceof Element ? node : node?.parentElement;
  // An editor's own selection may reach past the lines it has drawn.
  if (!element || element.closest(".cm-editor")) return null;
  return selection.toString().trim() || null;
}

/** What was typed in the open Find in Files or Recent popup: the next search starts with it. */
function popupQuery(): string | null {
  const find = useFindPopup.getState();
  if (find.open) return queryOf(find.pattern);
  const recent = useRecentPopup.getState();
  return recent.open ? queryOf(recent.query) : null;
}

/**
 * The single-line selection a search starts from: text selected on the page, else the focused
 * editor's (a Find in Files preview, a diff pane), else the active editor's, as IDEA reads it from
 * the component in the action's context.
 */
export function searchSelectionText(): string | null {
  const page = pageSelectionText();
  if (page) return queryOf(page);
  const focused = document.activeElement?.closest(".cm-editor");
  const view = (focused instanceof HTMLElement ? EditorView.findFromDOM(focused) : null) ?? activeEditor()?.view;
  if (!view) return null;
  const { from, to } = view.state.selection.main;
  return to - from > MAX_QUERY ? null : queryOf(view.state.sliceDoc(from, to));
}

type PopupKind = "everywhere" | "recent" | "find" | "fileStructure" | "bookmarks";

export function closeAllPopups(except?: PopupKind) {
  if (except !== "bookmarks") useBookmarkPopups.setState({ chooser: null, list: false });
  if (except !== "everywhere") hideSearchEverywhere();
  if (except !== "recent") hideRecentPopup();
  if (except !== "find") hideFindPopup();
  if (except !== "fileStructure" && useFileStructurePopup.getState().open)
    useFileStructurePopup.setState({ open: false });
}

const useEverywhereOpen = () => useSearchEverywhere((s) => s.open);
const useRecentOpen = () => useRecentPopup((s) => s.open !== null);
const useFindOpen = () => useFindPopup((s) => s.open);

export function registerSearchPopups(): () => void {
  const se = (tab: Parameters<typeof showSearchEverywhere>[0]) => () => {
    const query = popupQuery() ?? searchSelectionText() ?? undefined;
    closeAllPopups("everywhere");
    showSearchEverywhere(tab, { query });
  };

  // Each plugin's Search Everywhere category gets its own action: tabs follow the enabled
  // plugins' order, so Tab-cycling to one is unreliable, while a keymap can name it directly.
  // No default shortcut: the user binds one in Settings › Keymap.
  let disposeCategoryActions: () => void = () => {};
  const registerCategoryActions = () => {
    disposeCategoryActions();
    const categories = searchCategories();
    disposeCategoryActions = categories.length
      ? registerActions(
          categories.map((category) => ({
            id: `navigate.searchEverywhere.${category.id.replace(/[^A-Za-z0-9_.-]/g, ".")}`,
            title: tx`Search Everywhere: ${category.title}`,
            category: "Navigate" as const,
            keywords: ["search everywhere", category.title],
            when: "projectOpen",
            run: se(category.id),
          })),
        )
      : () => {};
  };
  registerCategoryActions();

  const disposers: Array<() => void> = [
    onSearchCategoriesChanged(registerCategoryActions),
    registerOverlay({
      id: "search.everywhere",
      component: lazyWhen(
        useEverywhereOpen,
        () => import("./everywhere/SearchEverywhere").then((m) => m.SearchEverywhereOverlay),
        { prefetch: true },
      ),
    }),
    registerOverlay({
      id: "search.recent",
      component: lazyWhen(useRecentOpen, () => import("./recent/RecentPopups").then((m) => m.RecentPopupsOverlay), {
        prefetch: true,
      }),
    }),
    registerOverlay({
      id: "search.findInFiles",
      component: lazyWhen(useFindOpen, () => import("./find/FindInFiles").then((m) => m.FindInFilesOverlay), {
        prefetch: true,
      }),
    }),
    registerOverlay({ id: "search.scopes", component: ScopesDialogOverlay }),
    registerActions([
      {
        id: "navigate.searchEverywhere",
        title: "Search Everywhere",
        category: "Navigate",
        icon: "search",
        keywords: ["find", "goto", "everything"],
        run: se("all"),
      },
      {
        id: "navigate.gotoClass",
        title: "Go to Class…",
        category: "Navigate",
        keywords: ["type", "interface", "struct"],
        when: "projectOpen",
        run: se("classes"),
      },
      {
        id: "navigate.gotoFile",
        title: "Go to File…",
        category: "Navigate",
        icon: "file",
        keywords: ["open file"],
        when: "projectOpen",
        run: se("files"),
      },
      {
        id: "navigate.gotoSymbol",
        title: "Go to Symbol…",
        category: "Navigate",
        keywords: ["function", "method", "field"],
        when: "projectOpen",
        run: se("symbols"),
      },
      {
        // The request mappings the IDE indexed (Search Everywhere's Endpoints): type a URL, open its
        // handler. No default shortcut; RestfulToolkit users bind `Ctrl+\` in Settings › Keymap.
        id: "navigate.gotoEndpoint",
        title: "Go to Endpoint…",
        category: "Navigate",
        keywords: ["url", "route", "request mapping", "service url"],
        when: "projectOpen",
        run: se("endpoints"),
      },
      {
        id: "navigate.findAction",
        title: "Find Action…",
        category: "Help",
        keywords: ["command", "palette"],
        run: se("actions"),
      },
      {
        id: "navigate.searchText",
        title: "Search Text Everywhere",
        category: "Navigate",
        keywords: ["grep", "find text"],
        when: "projectOpen",
        run: se("text"),
      },
      {
        id: "navigate.recentFiles",
        title: "Recent Files",
        category: "Navigate",
        icon: "history",
        keywords: ["switcher"],
        when: "projectOpen",
        run: () => {
          closeAllPopups("recent");
          showRecentPopup("files");
        },
      },
      {
        id: "navigate.switcher",
        title: "Switcher",
        category: "Navigate",
        keywords: ["recent files", "tabs"],
        when: "projectOpen",
        run: () => {
          closeAllPopups("recent");
          cycleSwitcher(1);
        },
      },
      {
        id: "navigate.switcherBack",
        title: "Switcher (Backward)",
        category: "Navigate",
        hidden: true,
        when: "projectOpen",
        run: () => {
          closeAllPopups("recent");
          cycleSwitcher(-1);
        },
      },
      {
        id: "find.inPath",
        title: "Find in Files…",
        category: "Find",
        icon: "search",
        keywords: ["grep", "search in path"],
        when: "projectOpen",
        run: ({ arg, ctx }) => {
          const everywhere = useSearchEverywhere.getState();
          const recent = useRecentPopup.getState();
          const typed = queryOf(everywhere.open ? everywhere.query : recent.open ? recent.query : "");
          closeAllPopups("find");
          showFindPopup(false, { ...parseFindArg(arg, ctx), selection: typed ?? searchSelectionText() });
        },
      },
      {
        id: "find.replaceInPath",
        title: "Replace in Files…",
        category: "Find",
        icon: "replace",
        when: "projectOpen",
        run: ({ arg, ctx }) => {
          closeAllPopups("find");
          showFindPopup(true, { ...parseFindArg(arg, ctx), selection: searchSelectionText() });
        },
      },
    ]),
  ];
  return () => {
    closeAllPopups();
    disposeCategoryActions();
    disposers.reverse().forEach((d) => d());
  };
}
