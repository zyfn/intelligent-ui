import { loadSkillsFromDir, formatSkillsForPrompt } from "@earendil-works/pi-coding-agent";
import { config } from "@chat-agent/config";

export const skillsDirectory = config.paths.skills;
const discovered = loadSkillsFromDir({ dir: skillsDirectory, source: "project" });
if (discovered.diagnostics.length) {
  throw new Error(`Invalid project skills: ${JSON.stringify(discovered.diagnostics)}`);
}
export const agentSkills = discovered.skills;
export const skillsPrompt = formatSkillsForPrompt(agentSkills);
