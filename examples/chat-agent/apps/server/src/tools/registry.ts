/** Application composition: only tools returned here are available to the Agent. */
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { AppConfig } from "@open-ui-pi/config";
import { createFlyaiClient } from "./flyai/client";
import { createFlyaiTools } from "./flyai/tools";
import { createLocationTools } from "./local/tools";
import { createWebClient } from "./web/client";
import { createWebTools } from "./web/tools";
import { createWikimediaClient } from "./images/client";
import { createImageSearchTool } from "./images/tools";
import { createResourceReadTool } from "./resources/read";

export function createTools(settings: AppConfig, workspaceRoot: string): AgentTool[] {
  const tools = [
    createResourceReadTool(workspaceRoot, settings.paths.skills, settings.paths.openuiContract),
    ...createLocationTools(),
    ...createWebTools(createWebClient(settings.tools.web)),
    createImageSearchTool(createWikimediaClient(settings.tools.images)),
    ...createFlyaiTools(createFlyaiClient(settings.tools.flyai, settings.subprocessEnvironment)),
  ];
  if (new Set(tools.map(tool => tool.name)).size !== tools.length) throw new Error("Duplicate registered tool name");
  return tools;
}
