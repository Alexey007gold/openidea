import { act, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/platform/ipc", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/platform/ipc")>();
  return { ...real, call: vi.fn() };
});

vi.mock("../DiffEditor", () => ({ DiffEditor: () => <div /> }));

import { ChangesTree } from "../CommitView";
import { ComparisonTree } from "../ComparisonTree";
import { buildFileTree } from "../fileTree";
import { FileChecklist } from "../shelf";
import type { DiffData } from "../diffInput";
import { useVcs } from "../store";
import { useProject } from "@/platform/project";
import { useProjectRoots } from "@/platform/projectRoots";

const change = (relPath: string) => ({
  path: `/p/${relPath}`,
  relPath,
  staged: null,
  unstaged: "modified" as const,
  renamedFrom: null,
});

/** The tree row (`role=treeitem`) showing `name`. */
const row = (name: string) => screen.getByText(name).closest('[role="treeitem"]') as HTMLElement;

describe("test files in the changes tree (#931)", () => {
  beforeEach(() => {
    localStorage.clear();
    useProject.setState({
      project: { name: "p", root: "/p", trusted: true, isGit: true, settings: {} } as never,
      settings: {} as never,
    });
    useProjectRoots.setState({
      root: "/p",
      detected: [{ path: "src/test/java", kind: "test", detectedFrom: "pom.xml" }],
    });
    useVcs.setState({
      root: "/p",
      repo: "/p",
      roots: ["/p"],
      status: [
        change("src/main/java/App.java"),
        change("src/test/java/AppTest.java"),
        change("web/button.test.ts"),
        change("web/button.ts"),
      ],
    });
  });

  it("tints files under a test root or named like a test, as IDEA's Tests scope does", () => {
    render(<ChangesTree mode="local" />);
    expect(row("AppTest.java").style.getPropertyValue("--row-tint")).toBe("var(--file-color-green)");
    expect(row("button.test.ts").style.getPropertyValue("--row-tint")).toBe("var(--file-color-green)");
    expect(row("App.java").style.getPropertyValue("--row-tint")).toBe("");
    expect(row("button.ts").style.getPropertyValue("--row-tint")).toBe("");
  });

  it("follows a folder being marked as test sources", () => {
    render(<ChangesTree mode="local" />);
    expect(row("App.java").style.getPropertyValue("--row-tint")).toBe("");
    act(() => useProjectRoots.setState({ detected: [{ path: "src/main/java", kind: "test", detectedFrom: null }] }));
    expect(row("App.java").style.getPropertyValue("--row-tint")).toBe("var(--file-color-green)");
  });

  const tintOf = (name: string) => row(name).style.getPropertyValue("--row-tint");

  it("tints the checklist of Shelve, Rollback and Create Patch", () => {
    render(<FileChecklist files={useVcs.getState().status} selected={new Set()} onChange={() => {}} label="Files" />);
    expect(tintOf("AppTest.java")).toBe("var(--file-color-green)");
    expect(tintOf("App.java")).toBe("");
  });

  it("tints a comparison tree, as Push and Compare with Branch list files", () => {
    const files = ["src/main/java/App.java", "src/test/java/AppTest.java"];
    render(
      <ComparisonTree
        tree={buildFileTree(files, (f) => f)}
        current={null}
        onSelect={() => {}}
        diffFor={(f) => ({ path: `/p/${f}` }) as DiffData}
        renderDetails={() => null}
        ariaLabel="Changed files"
        inlineDiff={false}
      />,
    );
    expect(tintOf("AppTest.java")).toBe("var(--file-color-green)");
    expect(tintOf("App.java")).toBe("");
  });

  it("paints nothing in a window that has no project, rather than everything as non-project", () => {
    useProject.setState({ project: null });
    render(<FileChecklist files={useVcs.getState().status} selected={new Set()} onChange={() => {}} label="Files" />);
    expect(tintOf("App.java")).toBe("");
    expect(tintOf("AppTest.java")).toBe("");
  });
});
