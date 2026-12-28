import { expect, openFromTree, stubDesktop, test } from "./fixtures";

const ROOT = "/dev/acme-api";

test("a click elsewhere takes focus from a caret at a wrapped line's end", async ({ workbench: page }) => {
  await openFromTree(page, "build.gradle.kts");
  await stubDesktop(page);
  await page.evaluate(async (root) => {
    const handlers = window.__ipc.handlers;
    handlers.vcs_roots = () => [{ root, operation: null, head: "main", headCommit: "1111111" }];
    handlers.vcs_status = () => [];
    const path = "/src/features/vcs/store.ts";
    const { useVcs, refreshNow } = await import(/* @vite-ignore */ path);
    useVcs.setState({ available: true, root, repo: root, branchesLoaded: false, stashesLoaded: false });
    await refreshNow();
  }, ROOT);
  await page.keyboard.press("Meta+k");
  const message = page.getByRole("textbox", { name: "Commit message" });
  await expect(message).toBeFocused();
  await page.keyboard.type("several words that are long enough to wrap the commit message onto a second line");
  const line = (await message.locator(".cm-line").boundingBox())!;
  await page.mouse.click(line.x + line.width - 3, line.y + 6);

  const status = (await page.getByRole("contentinfo").boundingBox())!;
  await page.mouse.click(status.x + status.width / 2, status.y + status.height / 2);
  await page.waitForTimeout(200);

  await expect(message).not.toBeFocused();
});
