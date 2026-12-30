import assert from "node:assert/strict";
import test from "node:test";
import { createImageSearchTool } from "../src/tools/images/tools";
import { createWikimediaClient } from "../src/tools/images/client";
import { loadConfig, workspaceRoot } from "@open-ui-pi/config";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";

const settings = loadConfig(parseEnv(readFileSync(join(workspaceRoot, ".env.example"), "utf8")));
const imageSearch = createImageSearchTool(createWikimediaClient(settings.tools.images));

test("image search preserves image provenance and license and excludes non-image files", async (t) => {
  t.mock.method(globalThis, "fetch", async (input: URL) => {
    assert.equal(input.hostname, "commons.wikimedia.org");
    assert.equal(input.searchParams.get("gsrnamespace"), "6");
    return Response.json({ query: { pages: [
      { title: "File:Audio.ogg", index: 1, imageinfo: [{ mime: "audio/ogg", url: "https://upload.wikimedia.org/audio.ogg" }] },
      { title: "File:Lake.jpg", index: 2, imageinfo: [{ mime: "image/jpeg", url: "https://upload.wikimedia.org/lake.jpg",
        thumburl: "https://upload.wikimedia.org/thumb/lake.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:Lake.jpg",
        extmetadata: { Artist: { value: "Photo author" }, LicenseShortName: { value: "CC BY-SA 4.0" },
          LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0/" } } }] },
    ] } });
  });
  const result = await imageSearch.execute("test", { query: "lake", count: 2 });
  const block = result.content[0];
  assert.equal(block.type, "text");
  if (block.type !== "text") throw new Error("Missing tool text");
  const payload = JSON.parse(block.text);
  assert.equal(payload.images.length, 1);
  assert.equal(typeof payload.images[0].id, "string");
  assert.match(payload.images[0].id, /^img\d+_[0-9a-f]{12}$/);
  assert.equal("url" in payload.images[0], false);
  assert.equal("imageUrl" in payload.images[0], false);
  assert.equal(payload.images[0].artistHtml, "Photo author");
  assert.equal(payload.images[0].license, "CC BY-SA 4.0");
  const sc = result.structuredContent as Record<string, any>;
  assert.equal(sc.images[0].imageUrl, "https://upload.wikimedia.org/thumb/lake.jpg");
  assert.equal(sc.images[0].pageUrl, "https://commons.wikimedia.org/wiki/File:Lake.jpg");
  const env = sc.componentResults[payload.images[0].id];
  assert.equal(env.status, "resolved");
  assert.equal(env.state.imageUrl, "https://upload.wikimedia.org/thumb/lake.jpg");
  assert.equal(env.state.url, "https://commons.wikimedia.org/wiki/File:Lake.jpg");
  assert.equal(Object.hasOwn(result.details, "structuredContent"), false);
});

test("upstream image search failures are errors, while valid empty results remain empty", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async () => Response.json({ error: { code: "maxlag" } }));
  const failure = await imageSearch.execute("failed", { query: "lake" });
  assert.equal(failure.isError, true);
  mock.mock.mockImplementation(async () => Response.json({ batchcomplete: true }));
  const empty = await imageSearch.execute("empty", { query: "no such image" });
  assert.notEqual(empty.isError, true);
  const block = empty.content[0];
  assert.equal(block.type, "text");
  if (block.type === "text") assert.deepEqual(JSON.parse(block.text).images, []);
});
