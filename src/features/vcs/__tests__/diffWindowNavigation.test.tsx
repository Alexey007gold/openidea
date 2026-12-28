import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { _provideDocumentAttacher } from "@/editor/api";

const win = vi.hoisted(() => ({ kind: "diff" }));
vi.mock("@/platform/auxWindow", async (original) => ({
  ...(await original<typeof import("@/platform/auxWindow")>()),
  auxiliaryWindow: () => ({ kind: win.kind, parent: "main" }),
}));

import { viewerBase } from "../cm";
import { DiffEditor } from "../DiffEditor";
import { diffInput } from "../diffInput";
import { useVcs } from "../store";

afterEach(() => _provideDocumentAttacher(null));

describe("navigation in a diff window", () => {
  it("opens both revisions of a commit's diff, and the file their navigation maps onto", async () => {
    useVcs.setState({ root: "/repo", repo: "/repo", roots: ["/repo"] });
    const attach = vi.fn((_path: string) => Promise.reject(new Error("unavailable")));
    _provideDocumentAttacher(attach);
    const input = diffInput({
      path: "/repo/A.java",
      left: { type: "rev", rev: "a".repeat(40) },
      right: { type: "rev", rev: "b".repeat(40) },
    });
    const { unmount } = render(<DiffEditor input={input} />);
    await waitFor(() => expect(attach).toHaveBeenCalledTimes(3));
    const opened = attach.mock.calls.map(([path]) => path);
    expect(opened.filter((path) => path.startsWith("git-revision:"))).toHaveLength(2);
    expect(opened).toContain("/repo/A.java");
    unmount();
  });

  it("leaves ⌘-click to navigation instead of adding a caret", () => {
    const state = EditorState.create({ extensions: viewerBase({ readOnly: true }) });
    const click = { button: 0, metaKey: true, ctrlKey: false, altKey: false, shiftKey: false } as MouseEvent;
    const adds = state.facet(EditorView.clickAddsSelectionRange);
    expect(adds.length).toBeGreaterThan(0);
    expect(adds[0]!(click)).toBe(false);
  });
});
