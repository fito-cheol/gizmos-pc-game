// dist/ 멀티파일 번들을 모든 에셋(JS/CSS/이미지/glb) 인라인 단일 HTML로 합친다.
//   입력: dist/index.html, dist/main.js, dist/main.css, dist/assets/*
//   출력: deploy/index.html  (< 16MiB 유지, 초과 시 실패)
//
// 에셋 파일명은 HTML 주석 매니페스트(sha256 기준)로 함께 기록해,
// tools/extract-assets.mjs가 단일 파일에서 원본 에셋을 되돌릴 수 있게 한다.

import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const MAX_BYTES = 16 * 1024 * 1024;

const MIME = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".svg": "image/svg+xml",
};

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function buildSingleFile(root) {
  const dist = path.join(root, "dist");
  const deployDir = path.join(root, "deploy");
  let html = await readFile(path.join(dist, "index.html"), "utf8");
  let js = await readFile(path.join(dist, "main.js"), "utf8");
  let css = "";
  if (existsSync(path.join(dist, "main.css"))) {
    css = await readFile(path.join(dist, "main.css"), "utf8");
  }

  // dist/ 루트의 에셋 파일 수집 (Bun 기본 에셋 네이밍: <이름>-<해시>.<확장자>)
  const assetFiles = (await readdir(dist)).filter((f) =>
    /\.(jpg|jpeg|png|webp|glb|svg)$/i.test(f),
  );
  const manifest = {};
  for (const file of assetFiles) {
    const ext = path.extname(file).toLowerCase();
    const mime = MIME[ext];
    if (!mime) continue;
    const buf = await readFile(path.join(dist, file));
    const b64 = buf.toString("base64");
    const dataUri = `data:${mime};base64,${b64}`;
    const sha256 = createHash("sha256").update(buf).digest("hex");
    // 번들 파일명에서 원본 이름을 복원한다: card-art-01-<hash>.jpg -> card-art-01.jpg
    const original = file.replace(/-[A-Za-z0-9]{8,}\./, ".");
    manifest[original] = { sha256, mime, size: buf.length };
    // JS/CSS 안에서 이 에셋을 가리키는 따옴표 문자열 전체를 data URI로 교체.
    const re = new RegExp(`(["'\`])[^"'\\\`\\n]*?${escapeRegExp(file)}\\1`, "g");
    const beforeJs = js.length;
    js = js.replace(re, `$1${dataUri}$1`);
    if (css) css = css.replace(re, `$1${dataUri}$1`);
    if (js.length === beforeJs) {
      console.warn(`경고: ${file} 참조를 main.js에서 찾지 못했습니다.`);
    }
  }

  // 남은 외부 에셋 참조가 있는지 확인.
  const leftover = js.match(/["'`][^"'`]*assets\/[^"'`]*["'`]/g);
  if (leftover) throw new Error(`인라인되지 않은 에셋 참조가 남았습니다: ${leftover.slice(0, 3).join(", ")}`);

  // CSS/JS 인라인 (JS 안의 </script> 는 이스케이프).
  const safeJs = js.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
  if (css) {
    html = html.replace(
      /<link rel="stylesheet"[^>]*>/,
      `<style>\n${css}\n</style>`,
    );
  }
  html = html.replace(
    /<script src="[^"]*" type="module"><\/script>/,
    `<script type="module">\n${safeJs}\n</script>`,
  );
  if (html.includes('src="./main.js') || html.includes('href="./main.css')) {
    throw new Error("단일 파일에 외부 main.js/main.css 참조가 남았습니다.");
  }

  // 에셋 매니페스트 주석 (추출용).
  const manifestJson = JSON.stringify({ version: 1, files: manifest });
  html = html.replace("</html>", `<!--ASSETS-MANIFEST:${manifestJson}-->\n</html>`);

  const bytes = Buffer.byteLength(html, "utf8");
  if (bytes >= MAX_BYTES) {
    throw new Error(`단일 파일이 16MiB를 초과합니다: ${(bytes / 1048576).toFixed(2)} MiB`);
  }
  await mkdir(deployDir, { recursive: true });
  await writeFile(path.join(deployDir, "index.html"), html);
  console.log(
    `단일 파일 완료: deploy/index.html (${(bytes / 1048576).toFixed(2)} MiB, 에셋 ${Object.keys(manifest).length}개 인라인)`,
  );
  return { bytes, assets: Object.keys(manifest).length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = path.resolve(process.argv[2] ?? ".");
  await buildSingleFile(root);
}
