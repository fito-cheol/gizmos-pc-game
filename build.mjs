// Monolith build:
//   1. 에셋 복원 — src/assets/ 바이너리가 없고 src/assets-data.json이 있으면 디코딩.
//   2. 클라이언트 번들 — src/main.tsx -> dist/ (정적, 상대 경로).
//   3. 서버 호스트 — shared/host.ts -> server/host.js (Node 실행용, bun 번들).
//   4. 단일 파일 — dist/ + 에셋 인라인 -> deploy/index.html (scripts/make-single.mjs).
//
// 실행: bun run build.mjs   (--client-only: 2번만)

import { cp, mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const clientOnly = process.argv.includes("--client-only");

async function ensureAssets() {
  const need = ["bg-lab.jpg", "card-art-01.jpg", "gizmos-table.glb"];
  const missing = need.filter((f) => !existsSync(path.join(root, "src/assets", f)));
  if (!missing.length) return;
  const dataPath = path.join(root, "src/assets-data.json");
  if (!existsSync(dataPath)) {
    throw new Error(
      `에셋이 없습니다 (${missing.join(", ")}). src/assets-data.json이 없어 복원할 수 없습니다. ` +
        `deploy/index.html에서 추출하세요: bun tools/extract-assets.mjs`,
    );
  }
  console.log("에셋 복원 중: src/assets-data.json -> src/assets/");
  const data = JSON.parse(await readFile(dataPath, "utf8"));
  await mkdir(path.join(root, "src/assets"), { recursive: true });
  for (const [name, b64] of Object.entries(data.files)) {
    await writeFile(path.join(root, "src/assets", name), Buffer.from(b64, "base64"));
  }
  console.log(`에셋 ${Object.keys(data.files).length}개 복원 완료`);
}

async function buildClient() {
  console.log("클라이언트 번들 중: src/main.tsx -> dist/");
  const result = await Bun.build({
    entrypoints: [path.join(root, "src/main.tsx")],
    outdir: path.join(root, "dist"),
    target: "browser",
    minify: true,
    sourcemap: "none",
    loader: { ".jpg": "file", ".glb": "file", ".png": "file" },
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("클라이언트 번들 실패");
  }
  // index.html 복사 (main.css가 실제로 나왔을 때만 stylesheet 링크 유지).
  let html = await readFile(path.join(root, "index.html"), "utf8");
  const hasCss = existsSync(path.join(root, "dist/main.css"));
  if (!hasCss) html = html.replace(/ *<link rel="stylesheet"[^>]*>\n?/, "");
  await writeFile(path.join(root, "dist/index.html"), html);
  const files = [];
  for (const out of result.outputs) files.push(path.relative(root, out.path));
  console.log("번들 완료:", files.join(", "));
}

async function buildServerHost() {
  console.log("서버 호스트 번들 중: shared/host.ts -> server/host.js");
  const result = await Bun.build({
    entrypoints: [path.join(root, "shared/host.ts")],
    outdir: path.join(root, "server"),
    target: "node",
    format: "esm",
    minify: false,
    sourcemap: "none",
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("서버 호스트 번들 실패");
  }
  console.log("서버 호스트 완료: server/host.js");
}

async function buildSingle() {
  console.log("단일 파일 생성 중: dist/ -> deploy/index.html");
  const { buildSingleFile } = await import("./scripts/make-single.mjs");
  await buildSingleFile(root);
}

await ensureAssets();
await buildClient();
if (!clientOnly) {
  await buildServerHost();
  await buildSingle();
}
console.log("빌드 완료.");
