import { expect, stubDesktop, test } from "./fixtures";

const before = Array.from({ length: 108 }, (_, i) =>
  i % 8 === 0 ? `## Section ${i}` : i % 2 ? "" : `${i} ${"word ".repeat(i % 3 ? 8 : 90)}`,
).join("\n");
const after = before.replace("\n68 ", "\n68 changed ");

for (const syncScroll of [true, false]) {
  test(`opens a diff with its first change in view, sync scroll ${syncScroll}`, async ({ workbench: page }) => {
    await stubDesktop(page);
    await page.evaluate(
      async ([a, b, sync]) => {
        localStorage.setItem(
          "openidea.vcs.diffOptions",
          JSON.stringify({ mode: "split", collapse: false, syncScroll: sync }),
        );
        const path = "/src/features/vcs/diffInput.ts";
        const { openDiff } = await import(/* @vite-ignore */ path);
        await openDiff({
          path: "/dev/acme-api/long.md",
          left: { type: "text", text: a, label: "HEAD" },
          right: { type: "text", text: b, label: "Working tree" },
        });
      },
      [before, after, syncScroll] as const,
    );
    const right = page.locator(".cm-merge-b .cm-changedLine");
    await expect(right).toBeInViewport();
    await page.waitForTimeout(500);
    await expect(right).toBeInViewport();
    if (syncScroll) await expect(page.locator(".cm-merge-a .cm-changedLine")).toBeInViewport();
    const left = page.locator(".cm-merge-a .cm-scroller");
    await left.evaluate((el) => (el.scrollTop = 1400));
    await page.waitForTimeout(300);
    expect(await left.evaluate((el) => el.scrollTop)).toBe(1400);
  });
}
