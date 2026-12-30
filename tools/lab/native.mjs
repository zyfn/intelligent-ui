import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// A private host beside Gallery preserves the package and media paths.
// Nothing in either application imports the lab or builds its probes.
export function prepareLab(root, configuration) {
  const gallery = join(root, "examples/gallery");
  const host = join(root, "examples", ".derived-lab-" + configuration);
  const chat = join(root, "examples/chat-agent/apple/Sources/IUIChatShared");
  const project = "IUIGallery.xcodeproj";
  mkdirSync(host, { recursive: true });
  for (const path of ["Sources", "Resources", project + "/project.pbxproj", project + "/xcshareddata"]) {
    cpSync(join(gallery, path), join(host, path), { recursive: true });
  }

  const read = path => readFileSync(path, "utf8");
  const target = "Tests/IUIGallerySnapshotTests";
  mkdirSync(join(host, target), { recursive: true });
  const source = "IUIGallerySnapshotTests.swift";
  // A same-file extension lets the harness replay recorded events through
  // the private reducer without adding a production API or compiler flag.
  const bridge = `
extension ChatViewModel {
    func replay(_ event: ChatStreamEvent, activeAssistantId: inout String, hostContext: HostContext) {
        applyStreamEvent(event, activeAssistantId: &activeAssistantId, hostContext: hostContext)
    }
}`;
  cpSync(join(gallery, target, source), join(host, target, source));
  // Add separate sources to the temporary XCTest target using the project
  // model. No edits to a view body or reliance on declaration spelling.
  const projectFile = join(host, project, "project.pbxproj");
  const model = JSON.parse(execFileSync("plutil", ["-convert", "json", "-o", "-", projectFile]));
  const objects = model.objects;
  const tests = Object.values(objects).find(o => o.isa === "PBXNativeTarget" && o.name === "IUIGallerySnapshotTests");
  const phase = tests?.buildPhases.map(key => objects[key]).find(o => o.isa === "PBXSourcesBuildPhase");
  if (!phase) throw Error("Missing snapshot test target");
  function include(name, contents) {
    const n = phase.files.length.toString(16).padStart(22, "0");
    const ref = "AA" + n, build = "AB" + n;
    if (objects[ref] || objects[build]) throw Error("Duplicate lab source identifier");
    const path = join(target, name + ".swift");
    writeFileSync(join(host, path), contents);
    objects[ref] = { isa:"PBXFileReference", lastKnownFileType:"sourcecode.swift", path, sourceTree:"SOURCE_ROOT" };
    objects[build] = { isa:"PBXBuildFile", fileRef:ref };
    objects[objects[model.rootObject].mainGroup].children.push(ref);
    phase.files.push(build);
  }
  for (const name of ["ChatModels", "ChatAPIClient", "ChatImageLoader", "ChatMessageSurfaceView", "ChatViewModel"]) {
    include(name, read(join(chat, name + ".swift")) + (name === "ChatViewModel" ? bridge : ""));
  }
  for (const name of ["CraftCapture", "CraftBenchmark"]) {
    include(name, read(new URL("./" + name + ".swift", import.meta.url)));
  }
  execFileSync("plutil", ["-convert", "xml1", "-o", projectFile, "-"], {input: JSON.stringify(model)});
  return join(host, project);
}
