// deploy/index.html(단일 파일)의 data URI에서 원본 에셋 파일을 되돌린다.
//   bun tools/extract-assets.mjs [단일파일 경로] [출력 디렉토리]
// 기본값: deploy/index.html -> src/assets/
// 단일 파일 끝의 ASSETS-MANIFEST 주석(sha256 기준)으로 파일명을 매칭한다.

import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const singlePath = path.resolve(process.argv[2] ?? path.join(root, "deploy/index.html"));
const outDir = path.resolve(process.argv[3] ?? path.join(root, "src/assets"));

const html = await readFile(singlePath, "utf8");
const m = html.match(/<!--ASSETS-MANIFEST:(.*?)-->/s);
if (!m) throw new Error("매니페스트 주석이 없습니다. 이 단일 파일에서는 에셋을 추출할 수 없습니다.");
const manifest = JSON.parse(m[1]).files;
const byHash = new Map(Object.entries(manifest).map(([name, info]) => [info.sha256, name]));

const re = /data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/g;
let found = 0;
let written = 0;
const missing = new Set(Object.keys(manifest));
await mkdir(outDir, { recursive: true });
for (const match of html.matchAll(re)) {
  found++;
  const buf = Buffer.from(match[2], "base64");
  const sha = createHash("sha256").update(buf).digest("hex");
  const name = byHash.get(sha);
  if (!name) continue;
  await writeFile(path.join(outDir, name), buf);
  missing.delete(name);
  written++;
}
console.log(`data URI ${found}개 중 ${written}개 파일 복원 -> ${outDir}`);
if (missing.size) console.warn(`복원되지 않음: ${[...missing].join(", ")}`);
