import type { RunConfigTypeContribution } from "@/workbench/contributions";
import { formatArgs, parseArgs } from "./configs";
import { dropFlag } from "./scriptArgs";

const RUNNERS: Record<string, string[]> = {
  npm: ["npx"],
  pnpm: ["pnpm", "exec"],
  yarn: ["yarn"],
  bun: ["bun", "x"],
};

export const jestType: RunConfigTypeContribution = {
  id: "jest",
  label: "Jest",
  icon: "file-js",
  description: "Run Jest tests",
  defaults: {},
  debugAdapter: "js-debug",
  isTest: true,
  ownsWorkingDirectory: true,
  fields: [
    {
      key: "packageDir",
      label: "package.json directory",
      mono: true,
      browse: "directory",
      placeholder: "Project root",
    },
    {
      key: "config",
      label: "Configuration",
      mono: true,
      browse: "file",
      placeholder: "jest.config.js",
      hint: "Passed as --config; empty lets Jest find its configuration",
    },
    { key: "options", label: "Jest options", mono: true, placeholder: "e.g. --runInBand --coverage" },
    {
      key: "packageManager",
      label: "Package manager",
      control: "select",
      options: [{ value: "", label: "Auto" }, ...Object.keys(RUNNERS).map((v) => ({ value: v, label: v }))],
      hint: "Auto uses the test script's package manager from the gutter, and npx otherwise",
    },
  ],
  commandLine(p) {
    const config = p.config?.trim();
    const options = parseArgs(p.options ?? "");
    const args = config ? ["jest", "--config", config, ...dropFlag(options, ["--config", "-c"])] : ["jest", ...options];
    const [command, ...exec] = RUNNERS[p.packageManager ?? ""] ?? RUNNERS.npm!;
    return { command: command!, args: [...exec, ...args], cwd: p.packageDir?.trim() || null };
  },
  paramsFrom(c) {
    const line = [c.command, ...c.args];
    const manager = Object.keys(RUNNERS).find((m) => [...RUNNERS[m]!, "jest"].every((w, i) => line[i] === w));
    if (!manager) return null;
    const rest = line.slice(RUNNERS[manager]!.length + 1);
    const configured = rest[0] === "--config" && rest[1] !== undefined;
    return {
      packageDir: c.cwd ?? "",
      packageManager: manager,
      config: configured ? rest[1]! : "",
      options: formatArgs(rest.slice(configured ? 2 : 0)),
    };
  },
};
