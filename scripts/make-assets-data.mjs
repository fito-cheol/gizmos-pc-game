// src/assets/ 바이너리 에셋을 base64 UTF-8 텍스트 파일로 만든다.
//   bun scripts/make-assets-data.mjs
// GitHub snapshot-push는 바이너리(jpg/glb)를 올릴 수 없으므로, 스냅샷에는
// 이 JSON(텍스트)만 올리고 빌드 때 src/assets/로 디코딩해 복원한다.

import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dir = path.join(root, "src/assets");
const out = path.join(root, "src/assets-data.json");

const files = {};
for (const name of (await readdir(dir)).sort()) {
  if (!/\.(jpg|jpeg|png|webp|glb)$/i.test(name)) continue;
  const buf = await readFile(path.join(dir, name));
  files[name] = buf.toString("base64");
}
await writeFile(out, JSON.stringify({ version: 1, files }, null, 0));
const bytes = Buffer.byteLength(JSON.stringify({ version: 1, files }));
console.log(`작성: src/assets-data.json (${Object.keys(files).length}개 파일, ${(bytes / 1048576).toFixed(2)} MiB)`);
