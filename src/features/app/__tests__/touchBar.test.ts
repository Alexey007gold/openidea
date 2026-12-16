import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerActions } from "@/platform/actions";
import type { ContextKeys } from "@/platform/context";
import type { TouchBarItem } from "@/platform/ipc";
import { actionBar, domBar, modifiersOf, touchBar } from "../touchBar";

const noop = () => {};
const ids = [
  "build.buildProject",
  "run.chooseConfig",
  "run.run",
  "run.debug",
  "run.stop",
  "vcs.update",
  "vcs.commit",
  "toolwindow.commit",
  "navigate.back",
  "navigate.forward",
  "debug.toggleBreakpoint",
  "navigate.toggleBookmark",
  "terminal.openAt",
  "debug.rerun",
  "debug.resume",
  "debug.pause",
  "debug.stop",
  "debug.stepOver",
  "debug.stepInto",
  "debug.stepOut",
  "debug.viewBreakpoints",
  "debug.runToCursor",
  "debug.forceStepOver",
  "debug.forceStepInto",
  "debug.smartStepInto",
  "diff.prevDifference",
  "diff.nextDifference",
  "diff.prevFile",
  "diff.nextFile",
  "diff.goToChange",
  "diff.jumpToSource",
  "maven.reload",
];
const ran: [string, unknown][] = [];
let muted = false;
let dispose: () => void;

beforeEach(() => {
  ran.length = 0;
  muted = false;
  dispose = registerActions([
    ...ids.map((id) => ({
      id,
      title: id,
      when: id.startsWith("debug.step") ? "debugSessionPaused" : undefined,
      run: ({ arg }: { arg?: unknown }) => void ran.push([id, arg]),
    })),
    { id: "debug.muteBreakpoints", title: "Mute", toggled: () => muted, run: noop },
  ]);
  document.body.innerHTML = "";
});

afterEach(() => dispose());

const layout = (items: readonly TouchBarItem[]) =>
  items.map((item) => (item.kind === "space" ? `_${item.size}` : item.kind === "button" ? item.id : "scrubber"));

describe("action bars", () => {
  it("shows nothing without a project, a diff or a debug session", () => {
    expect(actionBar({}, "")).toBeNull();
  });

  it("shows IntelliJ's default bar with the selected configuration's name", () => {
    const bar = actionBar({ projectOpen: true, "run.selectedName": "App" }, "")!;
    expect(layout(bar.layout.items)).toEqual([
      "build.buildProject",
      "run.chooseConfig",
      "run.run",
      "run.debug",
      "run.stop",
      "_small",
      "_large",
      "vcs.update",
      "vcs.commit",
      "toolwindow.commit",
    ]);
    const config = bar.layout.items[1]!;
    expect(config).toMatchObject({ kind: "button", title: "App", showTitle: true, symbol: null });
  });

  it("switches to navigation with ⌘ and to the terminal with ⌥", () => {
    const ctx = { projectOpen: true, editorPath: "/p/src/main.rs" };
    expect(layout(actionBar(ctx, "cmd")!.layout.items)).toEqual([
      "navigate.back",
      "navigate.forward",
      "_large",
      "debug.toggleBreakpoint",
      "navigate.toggleBookmark",
    ]);
    const alt = actionBar(ctx, "alt")!;
    expect(layout(alt.layout.items)).toEqual(["terminal.openAt"]);
    alt.press("terminal.openAt", null);
    expect(ran).toEqual([["terminal.openAt", "/p/src"]]);
  });

  it("keeps the main bar for modifiers without their own layout", () => {
    const ctx = { projectOpen: true };
    expect(actionBar(ctx, "shift")!.layout).toEqual(actionBar(ctx, "")!.layout);
  });

  it("shows the debugger bar, stepping only while paused", () => {
    muted = true;
    const ctx: ContextKeys = { projectOpen: true, debugSessionActive: true, debugSessionPaused: false };
    const bar = actionBar(ctx, "")!;
    expect(layout(bar.layout.items)).toEqual([
      "debug.rerun",
      "debug.resume",
      "debug.pause",
      "debug.stop",
      "_small",
      "debug.muteBreakpoints",
      "_flexible",
      "debug.stepOver",
      "debug.stepInto",
      "debug.stepOut",
      "_small",
      "debug.viewBreakpoints",
      "_flexible",
      "debug.runToCursor",
      "debug.forceStepOver",
      "debug.forceStepInto",
      "debug.smartStepInto",
      "_small",
    ]);
    const buttons = bar.layout.items.flatMap((item) => (item.kind === "button" ? [item] : []));
    expect(buttons.find((b) => b.id === "debug.stepOver")!.enabled).toBe(false);
    expect(buttons.find((b) => b.id === "debug.muteBreakpoints")!.highlighted).toBe(true);
    expect(buttons.every((b) => !b.showTitle && b.symbol)).toBe(true);
  });

  it("shows diff navigation in the requested order, ahead of the debugger", () => {
    const bar = actionBar({ projectOpen: true, diffEditorFocus: true, debugSessionActive: true }, "")!;
    expect(layout(bar.layout.items)).toEqual([
      "diff.prevDifference",
      "diff.nextDifference",
      "diff.prevFile",
      "diff.nextFile",
      "diff.goToChange",
      "diff.jumpToSource",
    ]);
  });

  it("shows Reload in the focused Maven tool window", () => {
    const ctx = { projectOpen: true, toolWindowFocus: true, activeToolWindow: "maven" };
    expect(layout(actionBar(ctx, "")!.layout.items)).toEqual(["maven.reload"]);
  });
});

describe("focused component bars", () => {
  it("shows a find bar's toggles and occurrences, and two toggles with ⌃", () => {
    document.body.innerHTML = `
      <div role="search">
        <input id="field" />
        <button aria-label="Match Case" aria-pressed="true" data-touch-bar="textformat" data-touch-bar-ctrl></button>
        <button aria-label="Words" aria-pressed="false" data-touch-bar="w.square" data-touch-bar-ctrl></button>
        <button aria-label="Regex" data-touch-bar="asterisk"></button>
        <button aria-label="Previous Occurrence" data-touch-bar="arrow.up" data-touch-bar-gap="large" disabled></button>
        <button aria-label="Next Occurrence" data-touch-bar="arrow.down"></button>
      </div>`;
    const field = document.getElementById("field");
    const bar = domBar(field, "")!;
    expect(bar.layout.items.map((item) => (item.kind === "button" ? item.title : item.kind))).toEqual([
      "Match Case",
      "Words",
      "Regex",
      "space",
      "Previous Occurrence",
      "Next Occurrence",
    ]);
    expect(bar.layout.items[0]).toMatchObject({ highlighted: true, showTitle: false });
    expect(bar.layout.items[4]).toMatchObject({ enabled: false });
    expect(bar.layout.centered).toBe(false);
    expect(domBar(field, "ctrl")!.layout.items.map((item) => item.kind === "button" && item.title)).toEqual([
      "Match Case",
      "Words",
    ]);
  });

  it("centers a dialog's buttons, highlights the default one and clicks it when pressed", () => {
    document.body.innerHTML = `
      <div role="dialog">
        <input id="name" />
        <button data-touch-bar="plus" data-touch-bar-title aria-label="Add New Configuration"></button>
        <div role="search"><button data-touch-bar="arrow.up" aria-label="Nested"></button></div>
        <button data-touch-bar>Cancel</button>
        <button data-touch-bar data-dialog-default>OK</button>
      </div>`;
    const ok = document.querySelector<HTMLButtonElement>("[data-dialog-default]")!;
    const click = vi.spyOn(ok, "click");
    const bar = domBar(document.getElementById("name"), "")!;
    expect(bar.layout.centered).toBe(true);
    expect(bar.layout.items).toMatchObject([
      { title: "Add New Configuration", symbol: "plus", showTitle: true },
      { title: "Cancel", symbol: null, showTitle: true, highlighted: false },
      { title: "OK", highlighted: true },
    ]);
    bar.press((bar.layout.items[2] as { id: string }).id, null);
    expect(click).toHaveBeenCalled();
  });

  it("lists a popup's items in a scrubber and picks the pressed one", () => {
    document.body.innerHTML = `
      <div data-popup role="dialog">
        <input id="filter" />
        <div role="listbox">
          <div role="option">App</div>
          <div role="option" aria-disabled="true">Broken</div>
          <div role="option">Tests</div>
        </div>
      </div>`;
    const tests = document.querySelectorAll<HTMLElement>('[role="option"]')[2]!;
    const click = vi.spyOn(tests, "click");
    const bar = domBar(document.getElementById("filter"), "")!;
    expect(bar.layout.items).toEqual([{ kind: "scrubber", id: "touch-bar-list", items: ["App", "Tests"] }]);
    bar.press("touch-bar-list", 1);
    expect(click).toHaveBeenCalled();
  });

  it("uses a menu item's label, not its shortcut", () => {
    document.body.innerHTML = `
      <div role="menu">
        <button role="menuitem" id="first"><span data-touch-bar-label>Copy</span><span>⌘C</span></button>
      </div>`;
    const bar = domBar(document.getElementById("first"), "")!;
    expect(bar.layout.items).toEqual([{ kind: "scrubber", id: "touch-bar-list", items: ["Copy"] }]);
  });

  it("falls back to the context bar for a focused component with nothing to show", () => {
    document.body.innerHTML = `<div role="dialog"><input id="plain" /></div>`;
    const plain = document.getElementById("plain");
    expect(domBar(plain, "")).toBeNull();
    expect(layout(touchBar({ diffEditorFocus: true }, plain, "").layout.items)[0]).toBe("diff.prevDifference");
    expect(touchBar({}, plain, "").layout.items).toEqual([]);
  });
});

describe("modifiersOf", () => {
  const keys = { metaKey: false, altKey: false, ctrlKey: false, shiftKey: false };
  it("names a single held modifier and ⌘⌥, nothing for other combinations", () => {
    expect(modifiersOf(keys)).toBe("");
    expect(modifiersOf({ ...keys, metaKey: true })).toBe("cmd");
    expect(modifiersOf({ ...keys, ctrlKey: true })).toBe("ctrl");
    expect(modifiersOf({ ...keys, metaKey: true, altKey: true })).toBe("cmd.alt");
    expect(modifiersOf({ ...keys, metaKey: true, shiftKey: true })).toBe("");
  });
});
