import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { RunConfig } from "@/platform/ipc";
import { profilerSupports } from "../profiler/model";
import { testBasesFor, testConfigFor } from "./context";
import { withJestBases } from "./jestBases";
import { OPTIMISTIC, produceContext, produceDirectory } from "./producers";
import { cacheRunTemplates } from "./runTemplates";
import { testsConfig } from "./testing/rerun";
import { watchLaunch } from "./testing/watch";
import { formParams, newConfigOfType, registerBuiltinTypes, typeFor, withParams } from "./types";

const npm = (script: string, extra: Partial<RunConfig> = {}): RunConfig => ({
  id: `npm:${extra.cwd ?? ""}:${script}`,
  name: `npm run ${script}`,
  kind: "npm",
  command: "npm",
  args: ["run", script],
  cwd: null,
  env: {},
  detected: true,
  isTest: true,
  debugAdapter: "js-debug",
  testRunner: "jest",
  ...extra,
});
const e2e = npm("test:e2e", { testRunner: "jest-config" });
const template = (config: string): RunConfig => ({
  ...npm("t"),
  id: "template:jest",
  kind: "jest",
  params: { config },
});
const content = "describe('cart', () => {\n  it('adds', () => {})\n})\n";
const input = { root: "/demo", path: "/demo/src/cart.test.ts", content, line: 1 };

let dispose: () => void;
beforeEach(() => {
  dispose = registerBuiltinTypes();
});
afterEach(() => {
  cacheRunTemplates([]);
  dispose();
});

describe("Jest gutter runs", () => {
  it("runs the template's configuration for every Jest script", () => {
    cacheRunTemplates([template("jest.ci.js")]);
    const bases = testBasesFor("src/cart.test.ts", [npm("test"), npm("test:cov"), e2e]);
    expect(bases.map((c) => [c.kind, ...c.args])).toEqual([["jest", "jest", "--config", "jest.ci.js"]]);
  });

  it("keeps a script with its own config on npm when the template names none", () => {
    const bases = testBasesFor("src/cart.test.ts", [npm("test"), npm("test:cov"), e2e]);
    expect(bases.map((c) => [c.kind, ...c.args])).toEqual([
      ["jest", "jest"],
      ["npm", "run", "test:e2e"],
    ]);
  });

  it("leaves other runners alone", () => {
    const vitest = npm("test", { testRunner: undefined });
    expect(withJestBases([vitest])).toEqual([vitest]);
  });

  it("runs one test, a file and a folder", () => {
    const configs = [npm("test")];
    expect(produceContext({ ...input, configs }, OPTIMISTIC)!.config).toMatchObject({
      kind: "jest",
      command: "npx",
      args: ["jest", "src/cart.test.ts", "-t", expect.stringMatching(/cart.*adds/)],
      debugAdapter: "js-debug",
    });
    expect(testConfigFor("src/cart.test.ts", configs)!.args).toEqual(["jest", "src/cart.test.ts"]);
    expect(produceDirectory({ path: "/demo/tests", root: "/demo", configs })!.config!.args).toEqual(["jest", "tests"]);
  });

  it("finds a file whose path has regex characters", () => {
    expect(testConfigFor("app/(auth)/a.test.ts", [npm("test")])!.args[1]).toBe("app/\\(auth\\)/a\\.test\\.ts");
  });

  it("runs each package in its own directory with the same configuration", () => {
    cacheRunTemplates([template("jest.config.js")]);
    const configs = [npm("test", { cwd: "apps/a" }), npm("test", { cwd: "apps/b" })];
    for (const cwd of ["apps/a", "apps/b"]) {
      expect(testConfigFor(`${cwd}/x.test.ts`, configs)).toMatchObject({
        cwd,
        args: ["jest", "--config", "jest.config.js", "x.test.ts"],
      });
    }
  });

  it("keeps the file and filter when the form is applied again", () => {
    cacheRunTemplates([template("jest.ci.js")]);
    const run = produceContext({ ...input, configs: [npm("test")] }, OPTIMISTIC)!.config!;
    expect(withParams(run, formParams(run)!).args).toEqual(run.args);
  });

  it("keeps Vitest first in a package that also runs Jest", () => {
    const vitest = npm("test", { testRunner: undefined });
    const bases = testBasesFor("src/cart.test.ts", [vitest, npm("test:legacy")]);
    expect(bases.map((c) => c.kind)).toEqual(["npm", "jest"]);
  });

  it("leaves a saved npm configuration as it is", () => {
    const saved = npm("test", { detected: false, args: ["run", "test", "--", "--runInBand"] });
    expect(withJestBases([saved])).toEqual([saved]);
  });

  it("drops the stored fields of a hand-made Jest configuration it narrows", () => {
    const made = withParams(newConfigOfType(typeFor("jest")!, []), { options: "--runInBand" });
    const file = testConfigFor("src/cart.test.ts", [made])!;
    expect(withParams(file, formParams(file)!).args).toEqual(["jest", "--runInBand", "src/cart.test.ts"]);
    const folder = produceDirectory({ path: "/demo/tests", root: "/demo", configs: [made] })!.config!;
    expect(withParams(folder, formParams(folder)!).args).toEqual(["jest", "--runInBand", "tests"]);
  });

  it("finds a folder whose path has regex characters", () => {
    const folder = { path: "/demo/app/(auth)/__tests__", root: "/demo", configs: [npm("test")] };
    expect(produceDirectory(folder)!.config!.args).toEqual(["jest", "app/\\(auth\\)/__tests__"]);
  });

  it("uses the test script's package manager unless the template picks one", () => {
    const line = () => {
      const run = testConfigFor("src/cart.test.ts", [npm("test", { command: "pnpm" })])!;
      return [run.command, ...run.args];
    };
    expect(line()).toEqual(["pnpm", "exec", "jest", "src/cart.test.ts"]);
    cacheRunTemplates([{ ...template(""), params: { packageManager: "yarn" } }]);
    expect(line()).toEqual(["yarn", "jest", "src/cart.test.ts"]);
  });

  it.each(["pnpm", "yarn", "bun"])("reruns, watches and profiles through %s", (command) => {
    const file = testConfigFor("src/cart.test.ts", [npm("test", { command })])!;
    const rerun = testsConfig(file, [["src/cart.test.ts", "cart", "adds"]], "adds") as RunConfig;
    expect(rerun.args).not.toContain("--");
    expect(watchLaunch(file, null)!.args.at(-1)).toBe("--watchAll");
    expect(profilerSupports(file, false)).toBe(true);
  });

  it("applies the template to the configuration of a package without a test script", () => {
    cacheRunTemplates([template("jest.ci.js")]);
    const detected = npm("jest", { kind: "jest", command: "pnpm", args: ["exec", "jest"] });
    const bases = testBasesFor("src/cart.test.ts", [detected]);
    expect(bases.map((c) => [c.command, ...c.args])).toEqual([["pnpm", "exec", "jest", "--config", "jest.ci.js"]]);
  });

  it("reruns and watches", () => {
    const file = testConfigFor("src/cart.test.ts", [npm("test")])!;
    const rerun = testsConfig(file, [["src/cart.test.ts", "cart", "adds"]], "adds") as RunConfig;
    expect(rerun.args[0]).toBe("jest");
    expect(rerun.args.slice(-3)).toEqual(["src/cart.test.ts", "-t", "^(?:cart (?:[>\\u203a] )?adds)$"]);
    expect(watchLaunch(file, null)!.args).toEqual(["jest", "src/cart.test.ts", "--watchAll"]);
  });
});
