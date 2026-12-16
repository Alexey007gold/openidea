import { actionToggled, executeActionFrom, getAction, isActionEnabled, useActions } from "@/platform/actions";
import { useContextKeys, type ContextKeys } from "@/platform/context";
import { commands, isTauri, type TouchBarItem, type TouchBarLayout, type TouchBarSpace } from "@/platform/ipc";
import { hostOs } from "./host";

export const TOUCH_BAR_EVENT = "openidea://touch-bar";

export type Modifiers = "" | "cmd" | "alt" | "ctrl" | "shift" | "cmd.alt";

type Slot =
  | {
      action: string;
      symbol?: string;
      showTitle?: boolean;
      title?: (ctx: ContextKeys) => string | undefined;
      arg?: (ctx: ContextKeys) => unknown;
    }
  | { space: TouchBarSpace };

type Variants = Partial<Record<Modifiers, readonly Slot[]>>;

const small: Slot = { space: "small" };
const large: Slot = { space: "large" };
const flexible: Slot = { space: "flexible" };

const parentDir = (path: unknown) =>
  typeof path === "string" && path.includes("/") ? path.slice(0, path.lastIndexOf("/")) || "/" : undefined;

const DEFAULT: Variants = {
  "": [
    { action: "build.buildProject", symbol: "hammer" },
    { action: "run.chooseConfig", showTitle: true, title: (ctx) => (ctx["run.selectedName"] as string) || undefined },
    { action: "run.run", symbol: "play.fill" },
    { action: "run.debug", symbol: "ladybug" },
    { action: "run.stop", symbol: "stop.fill" },
    small,
    large,
    { action: "vcs.update", symbol: "arrow.down.circle" },
    { action: "vcs.commit", symbol: "checkmark.circle" },
    { action: "toolwindow.commit", symbol: "sidebar.left" },
  ],
  cmd: [
    { action: "navigate.back", symbol: "chevron.left" },
    { action: "navigate.forward", symbol: "chevron.right" },
    large,
    { action: "debug.toggleBreakpoint", symbol: "circle.fill" },
    { action: "navigate.toggleBookmark", symbol: "bookmark" },
  ],
  alt: [{ action: "terminal.openAt", symbol: "terminal", arg: (ctx) => parentDir(ctx.editorPath) }],
};

const DEBUG: Variants = {
  "": [
    { action: "debug.rerun", symbol: "arrow.clockwise" },
    { action: "debug.resume", symbol: "play.fill" },
    { action: "debug.pause", symbol: "pause.fill" },
    { action: "debug.stop", symbol: "stop.fill" },
    small,
    { action: "debug.muteBreakpoints", symbol: "circle.slash" },
    flexible,
    { action: "debug.stepOver", symbol: "arrow.turn.down.right" },
    { action: "debug.stepInto", symbol: "arrow.down.to.line" },
    { action: "debug.stepOut", symbol: "arrow.up.to.line" },
    small,
    { action: "debug.viewBreakpoints", symbol: "circle.grid.2x2" },
    flexible,
    { action: "debug.runToCursor", symbol: "text.cursor" },
    { action: "debug.forceStepOver", symbol: "arrow.turn.right.down" },
    { action: "debug.forceStepInto", symbol: "arrow.down.to.line.compact" },
    { action: "debug.smartStepInto", symbol: "arrow.down.right" },
    small,
  ],
};

const DIFF: Variants = {
  "": [
    { action: "diff.prevDifference", symbol: "arrow.up" },
    { action: "diff.nextDifference", symbol: "arrow.down" },
    { action: "diff.prevFile", symbol: "arrow.left" },
    { action: "diff.nextFile", symbol: "arrow.right" },
    { action: "diff.goToChange", symbol: "list.bullet" },
    { action: "diff.jumpToSource", symbol: "pencil" },
  ],
};

const MAVEN: Variants = { "": [{ action: "maven.reload", symbol: "arrow.triangle.2.circlepath" }] };

function contextVariants(ctx: ContextKeys): Variants | undefined {
  if (ctx.diffEditorFocus) return DIFF;
  if (ctx.toolWindowFocus && ctx.activeToolWindow === "maven") return MAVEN;
  if (ctx.debugSessionActive) return DEBUG;
  if (ctx.projectOpen) return DEFAULT;
  return undefined;
}

function pick<T>(variants: Partial<Record<Modifiers, readonly T[]>>, mods: Modifiers): readonly T[] {
  const alternative = mods ? variants[mods] : undefined;
  return alternative?.length ? alternative : (variants[""] ?? []);
}

export interface Bar {
  layout: TouchBarLayout;
  press: (id: string, index: number | null) => void;
}

const EMPTY: Bar = { layout: { items: [], centered: false }, press: () => {} };

function trimSpaces(items: TouchBarItem[]): TouchBarItem[] {
  const first = items.findIndex((item) => item.kind !== "space");
  return first < 0 ? [] : items.slice(first);
}

export function actionBar(ctx: ContextKeys, mods: Modifiers): Bar | null {
  const variants = contextVariants(ctx);
  if (!variants) return null;
  const args = new Map<string, unknown>();
  const items: TouchBarItem[] = pick(variants, mods).flatMap((slot): TouchBarItem[] => {
    if ("space" in slot) return [{ kind: "space", size: slot.space }];
    const action = getAction(slot.action);
    if (!action) return [];
    args.set(slot.action, slot.arg?.(ctx));
    return [
      {
        kind: "button",
        id: slot.action,
        title: slot.title?.(ctx) ?? action.title,
        symbol: slot.symbol ?? null,
        showTitle: !!slot.showTitle || !slot.symbol,
        enabled: isActionEnabled(action, ctx),
        highlighted: actionToggled(action) === true,
      },
    ];
  });
  const trimmed = trimSpaces(items);
  if (!trimmed.some((item) => item.kind === "button")) return null;
  return {
    layout: { items: trimmed, centered: false },
    press: (id) => void executeActionFrom("toolbar", id, args.get(id)),
  };
}

const SCOPES =
  '[data-touch-bar-scope], [role="search"], [role="menu"], [data-popup], [role="dialog"], [role="alertdialog"]';
const LIST_ITEMS = '[role="menuitem"], [role="menuitemcheckbox"], [role="option"]';
const LIST = "touch-bar-list";

function label(el: HTMLElement): string {
  return (
    el.getAttribute("aria-label") ??
    el.querySelector("[data-touch-bar-label]")?.textContent ??
    el.textContent ??
    ""
  ).trim();
}

function owned(scope: Element, selector: string): HTMLElement[] {
  return [...scope.querySelectorAll<HTMLElement>(selector)].filter((el) => el.closest(SCOPES) === scope);
}

export function domBar(focused: Element | null, mods: Modifiers): Bar | null {
  const scope = focused?.closest(SCOPES);
  if (!scope) return null;
  const marked = owned(scope, "[data-touch-bar]").filter(
    (el) => mods !== "ctrl" || el.hasAttribute("data-touch-bar-ctrl"),
  );
  if (marked.length) {
    const items: TouchBarItem[] = marked.flatMap((el, i): TouchBarItem[] => {
      const symbol = el.getAttribute("data-touch-bar") || null;
      const gap = el.getAttribute("data-touch-bar-gap") as TouchBarSpace | null;
      const button: TouchBarItem = {
        kind: "button",
        id: `touch-bar-${i}`,
        title: label(el),
        symbol,
        showTitle: !symbol || el.hasAttribute("data-touch-bar-title"),
        enabled: !(el as HTMLButtonElement).disabled && el.getAttribute("aria-disabled") !== "true",
        highlighted:
          el.getAttribute("aria-pressed") === "true" ||
          el.hasAttribute("data-dialog-default") ||
          el.hasAttribute("data-touch-bar-highlight"),
      };
      return gap ? [{ kind: "space", size: gap }, button] : [button];
    });
    const dialog = scope.matches('[role="dialog"], [role="alertdialog"]') && !scope.hasAttribute("data-popup");
    return {
      layout: { items: trimSpaces(items), centered: dialog && !items.some((item) => item.kind === "space") },
      press: (id) => marked[Number(id.slice("touch-bar-".length))]?.click(),
    };
  }
  if (!scope.matches('[role="menu"], [data-popup]')) return null;
  const entries = owned(scope, LIST_ITEMS).filter((el) => el.getAttribute("aria-disabled") !== "true");
  if (!entries.length) return null;
  return {
    layout: { items: [{ kind: "scrubber", id: LIST, items: entries.map(label) }], centered: false },
    press: (_id, index) => (index === null ? undefined : entries[index]?.click()),
  };
}

export function touchBar(ctx: ContextKeys, focused: Element | null, mods: Modifiers): Bar {
  return domBar(focused, mods) ?? actionBar(ctx, mods) ?? EMPTY;
}

export function modifiersOf(e: { metaKey: boolean; altKey: boolean; ctrlKey: boolean; shiftKey: boolean }): Modifiers {
  if (e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey) return "cmd.alt";
  const held = [e.metaKey && "cmd", e.altKey && "alt", e.ctrlKey && "ctrl", e.shiftKey && "shift"].filter(Boolean);
  return held.length === 1 ? (held[0] as Modifiers) : "";
}

export function installTouchBar(): () => void {
  if (!isTauri()) return () => {};
  let disposed = false;
  let pushed = "";
  let mods: Modifiers = "";
  let bar = EMPTY;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let observed: Element | null = null;
  const observer = new MutationObserver(() => schedule());
  const cleanups: (() => void)[] = [];

  const observe = (scope: Element | null) => {
    if (scope === observed) return;
    observer.disconnect();
    observed = scope;
    if (scope)
      observer.observe(scope, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["disabled", "aria-disabled", "aria-pressed", "aria-label", "data-touch-bar"],
      });
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (disposed) return;
      const focused = document.activeElement;
      observe(focused?.closest(SCOPES) ?? null);
      bar = touchBar(useContextKeys.getState(), focused, mods);
      const key = JSON.stringify(bar.layout);
      if (key === pushed) return;
      pushed = key;
      void commands.touchBarSet(bar.layout);
    }, 50);
  };

  const onKey = (e: KeyboardEvent) => {
    const next = modifiersOf(e);
    if (next === mods) return;
    mods = next;
    schedule();
  };
  const onBlur = () => {
    if (!mods) return;
    mods = "";
    schedule();
  };

  void hostOs().then(async (os) => {
    if (os !== "macos" || disposed) return;
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const off = await getCurrentWebviewWindow().listen<{ id: string; index: number | null }>(
      TOUCH_BAR_EVENT,
      ({ payload }) => bar.press(payload.id, payload.index),
    );
    if (disposed) {
      off();
      return;
    }
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    cleanups.push(
      off,
      useContextKeys.subscribe(schedule),
      useActions.subscribe(schedule),
      () => window.removeEventListener("keydown", onKey, true),
      () => window.removeEventListener("keyup", onKey, true),
      () => window.removeEventListener("blur", onBlur),
      () => document.removeEventListener("focusin", schedule),
      () => document.removeEventListener("focusout", schedule),
    );
    schedule();
  });

  return () => {
    disposed = true;
    clearTimeout(timer);
    observer.disconnect();
    cleanups.forEach((cleanup) => cleanup());
    if (pushed && JSON.parse(pushed).items.length) void commands.touchBarSet({ items: [], centered: false });
  };
}
