import { describe, expect, it } from "vitest";
import { jestType } from "./jestType";

describe("jestType", () => {
  it("passes the configuration as one --config argument", () => {
    expect(
      jestType.commandLine({ packageDir: "web", config: "/my app/jest.config.js", options: "--ci" }),
    ).toMatchObject({ command: "npx", args: ["jest", "--config", "/my app/jest.config.js", "--ci"], cwd: "web" });
  });

  it("omits --config when Configuration is empty", () => {
    expect(jestType.commandLine({ options: "--ci" })).toMatchObject({ args: ["jest", "--ci"], cwd: null });
  });

  it("lets Configuration win over --config in the options", () => {
    for (const options of ["--config old.js --ci", "-c old.js --ci", "--config=old.js --ci"]) {
      expect(jestType.commandLine({ config: "new.js", options })!.args).toEqual(["jest", "--config", "new.js", "--ci"]);
    }
  });

  it("reads its params back from the command line", () => {
    const args = ["jest", "--config", "/my app/j.js", "a.test.ts", "-t", "^x y$"];
    const params = jestType.paramsFrom!({ command: "npx", args, cwd: "web" } as never)!;
    expect(params).toMatchObject({ packageDir: "web", config: "/my app/j.js" });
    expect(jestType.commandLine(params)!.args).toEqual(args);
  });

  it.each([
    ["", "npx", ["jest"]],
    ["npm", "npx", ["jest"]],
    ["pnpm", "pnpm", ["exec", "jest"]],
    ["yarn", "yarn", ["jest"]],
    ["bun", "bun", ["x", "jest"]],
  ])("runs Jest through '%s' and reads the line back", (packageManager, command, prefix) => {
    const line = jestType.commandLine({ packageManager, config: "ci.js" })!;
    expect([line.command, ...line.args]).toEqual([command, ...prefix, "--config", "ci.js"]);
    const params = jestType.paramsFrom!({ command: line.command, args: line.args, cwd: null } as never)!;
    expect(jestType.commandLine(params)).toEqual(line);
  });

  it("does not claim a package script", () => {
    expect(jestType.paramsFrom!({ command: "pnpm", args: ["run", "test"], cwd: null } as never)).toBeNull();
  });

  it("does not claim other npx commands", () => {
    expect(jestType.paramsFrom!({ command: "npx", args: ["cypress", "run"], cwd: null } as never)).toBeNull();
  });
});
