import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { root } from "../runner/shared.mjs";

const read = path => readFileSync(path, "utf8");
const cli = (...args) => execFileSync(process.execPath, [join(root,"evals/cli.mjs"),...args],
  {cwd:root, encoding:"utf8", stdio:"pipe"});
const npm = (name,...args) => execFileSync("npm",["run","--silent",name,"--",...args],
  {cwd:root, encoding:"utf8", stdio:"pipe"});
const temp = t => {
  const path = mkdtempSync(join(tmpdir(),"eval cli "));
  t.after(() => rmSync(path, {recursive:true,force:true}));
  return path;
};

test("Only the generative workflow is exposed by the SDK eval CLI", () => {
  const help = npm("eval");
  for (const command of ["list","prepare","run","report"]) assert.ok(help.includes("npm run eval -- " + command));
  assert.doesNotMatch(help,/--pilot|--pairs|fixed run/);
  assert.equal(cli("list").trim().split("\n").length,32);
  assert.equal(cli("list","--focus","state").trim().split("\n").length,4);
  assert.equal(cli("list","--focus","state","--group","commerce").trim().split("\n").length,2);
  assert.throws(()=>cli("list","--focus","invented"),/Empty selection/);
  assert.equal(cli("list","--brief","G09"),npm("eval:explore","--list","--brief","G09"));
  assert.throws(() => cli("run"), /需要生成式题包/);
  assert.throws(() => cli("run","--pilot"), /Unknown option/);
  assert.throws(() => cli("fixed","run"), /Unknown action/);
});

test("Both CLI entry points replay the same sealed input", t => {
  const dir = temp(t);
  const pack = join(dir, "task pack");
  npm("eval:explore","--brief","G01","--out",pack);
  for (const stage of [1,2,3]) writeFileSync(join(pack,"responses","G01-0"+stage+".mdx"),"第 "+stage+" 稿");
  const legacy = join(dir,"old");
  npm("eval:ui","--drafts",pack,"--out",legacy);
  cli("run",pack);
  const runs = join(pack,"runs");
  const current = join(runs,readdirSync(runs)[0]);
  assert.equal(read(join(current,"input.json")),read(join(legacy,"input.json")));
  const a = JSON.parse(read(join(legacy,"run.json")));
  const b = JSON.parse(read(join(current,"run.json")));
  for (const key of ["suiteHash","rubricHash","cases","generation","lightOnly"]) assert.deepEqual(a[key], b[key]);
  assert.equal(b.lightOnly,true);
  assert.equal(JSON.parse(read(join(current,"scores.json"))).summary.reviewed,0);
  assert.ok(existsSync(join(current,"index.html")));
  npm("eval:report","--run",legacy);
  assert.throws(() => cli("report",current,"--gate"),{status:1});
  writeFileSync(join(current,"instructions.json"),"{}");
  assert.throws(() => cli("report",current),/Changed instructions/);
  assert.throws(() => cli("run",pack,"--out",legacy),/EEXIST/);
});

test("Documentation links stay valid after moving an evaluation module", () => {
  const base = join(root,"evals");
  for (const file of readdirSync(base,{recursive:true}).filter(name => name.endsWith(".md"))) {
    for (const [,url] of read(join(base,file)).matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(https?:|#)/.test(url)) continue;
      assert.ok(existsSync(resolve(base,file,"..",url.split("#")[0])), file+" -> "+url);
    }
  }
});
