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

  // Instrument only the test compilation. Refuse to report an apparent
  // zero if a source change makes the probe's insertion point ambiguous.
  const read = path => readFileSync(path, "utf8");
  const row = read(join(chat, "ChatMessageSurfaceView.swift"));
  const anchor = "public var body: some View {";
  if (row.split(anchor).length !== 2) throw Error("Expected one public chat row body");
  const instrumented = row.replace(anchor, anchor + "\n        let _ = CraftCounters.record(message.id)");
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
  const sources = [
    read(join(gallery, target, source)),
    ...["ChatModels", "ChatAPIClient", "ChatImageLoader", "ChatViewModel"].map(name => read(join(chat, name + ".swift"))),
    bridge, instrumented,
    read(new URL("./CraftCapture.swift", import.meta.url)),
    read(new URL("./CraftBenchmark.swift", import.meta.url)),
  ];
  writeFileSync(join(host, target, source), sources.join("\n\n"));
  return join(host, project);
}
