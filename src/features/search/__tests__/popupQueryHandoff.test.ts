import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { executeAction } from "@/platform/actions";
import { setContext } from "@/platform/context";
import { activate } from "../index";
import { hideSearchEverywhere, useSearchEverywhere } from "../everywhere/store";
import { hideFindPopup, useFindPopup } from "../find/store";
import { hideRecentPopup, useRecentPopup } from "../recent/store";

let dispose: (() => void) | void;

const closeAll = () => {
  hideSearchEverywhere();
  hideFindPopup();
  hideRecentPopup();
};

beforeEach(() => {
  localStorage.clear();
  dispose = activate();
  setContext("projectOpen", true);
  closeAll();
});

afterEach(() => {
  closeAll();
  dispose?.();
  setContext("projectOpen", false);
});

describe("typed text follows from one search popup to the next", () => {
  it("takes Find in Files' text into Search Everywhere", async () => {
    useFindPopup.setState({ open: true, pattern: "OrderService" });
    await executeAction("navigate.searchEverywhere");
    expect(useSearchEverywhere.getState()).toMatchObject({ open: true, query: "OrderService" });
    expect(useFindPopup.getState().open).toBe(false);
  });

  it("takes Recent Files' speed search into Search Everywhere", async () => {
    await executeAction("navigate.recentFiles");
    useRecentPopup.setState({ query: "Pay" });
    await executeAction("navigate.searchEverywhere");
    expect(useSearchEverywhere.getState()).toMatchObject({ open: true, query: "Pay" });
    expect(useRecentPopup.getState().open).toBeNull();
  });

  it("takes Recent Files' speed search into Find in Files", async () => {
    await executeAction("navigate.recentFiles");
    useRecentPopup.setState({ query: "Refund" });
    await executeAction("find.inPath");
    expect(useFindPopup.getState()).toMatchObject({ open: true, pattern: "Refund" });
    expect(useRecentPopup.getState().open).toBeNull();
  });

  it("takes Search Everywhere's text into Find in Files", async () => {
    await executeAction("navigate.searchEverywhere");
    useSearchEverywhere.setState({ query: "Invoice" });
    await executeAction("find.inPath");
    expect(useFindPopup.getState()).toMatchObject({ open: true, pattern: "Invoice" });
    expect(useSearchEverywhere.getState().open).toBe(false);
  });
});
