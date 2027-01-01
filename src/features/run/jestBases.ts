import type { RunConfig } from "@/platform/ipc";
import { commandName } from "./commandName";
import { jestType } from "./jestType";
import { runTemplate } from "./runTemplates";
import { blankTemplate, newConfigOfType } from "./types";

export function withJestBases(configs: readonly RunConfig[]): RunConfig[] {
  const template = runTemplate(jestType.id);
  const configured = !!template?.params?.config?.trim();
  const directories = new Set<string>();
  return configs.flatMap((c) => {
    const runsJest = c.testRunner === "jest" || (configured && c.testRunner === "jest-config");
    if (!runsJest || !c.isTest || !c.detected || c.id.startsWith("context:")) return [c];
    const cwd = c.cwd ?? "";
    if (directories.has(cwd)) return [];
    directories.add(cwd);
    const made = newConfigOfType(jestType, [], {
      ...(template ?? blankTemplate(jestType)),
      params: {
        ...template?.params,
        packageDir: cwd,
        packageManager: template?.params?.packageManager || commandName(c.command),
      },
    });
    return [
      {
        ...c,
        ...made,
        id: `jest:${cwd}`,
        name: "jest",
        env: { ...c.env, ...made.env },
        detected: true,
        local: c.local,
        params: undefined,
        testRunner: undefined,
      },
    ];
  });
}
