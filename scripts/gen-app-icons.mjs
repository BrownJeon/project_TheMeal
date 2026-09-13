#!/usr/bin/env node
// 앱 아이콘 생성기 — 시안 A "밥 한 공기" (2026-09-13 사용자 확정)
//
// 도안 좌표는 이 파일의 GLYPH 하나뿐이다. 안드로이드 벡터·mipmap PNG·웹 아이콘·favicon 을
// 전부 여기서 뽑으므로, 아이콘을 고칠 때는 산출물을 손대지 말고 GLYPH/색을 고친 뒤 다시 돌린다.
//
//   node scripts/gen-app-icons.mjs
//
// sharp 는 NFS(noexec)에 node_modules 가 없어 미러(~/.node-local/themeal)의 것을 빌려 쓴다.
// 런처 아이콘은 APK 안에 들어가므로 바꾼 뒤에는 APK 재빌드·재설치가 필요하다(웹 배포로는 안 바뀐다).
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, existsSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(homedir(), '.node-local/themeal/package.json'));
const sharp = require('sharp');

const BG = '#C8471F'; // globals.css --accent · manifest theme_color
const FG = '#F6F7F4'; // globals.css --ground · manifest background_color
const SPLASH_BG = FG;

// 108dp 적응형 아이콘 좌표계 — 화면에 보이는 영역 18..90(72dp), 어떤 마스크에도 남는 안전 원 r=33.
// 가장 먼 점(공기 테두리 양끝)이 중심에서 23.7 이라 PWA maskable 안전 원(r=28.8)에도 들어간다.
const GLYPH = [
  'M36.9 47.65A17.1 12.6 0 0 1 71.1 47.65Z', // 밥
  'M30.6 50.35H77.4A23.4 18.9 0 0 1 30.6 50.35Z', // 공기
  'M48.15 67.45H59.85A2.25 2.25 0 0 1 59.85 71.95H48.15A2.25 2.25 0 0 1 48.15 67.45Z', // 굽
];

const SHAPES = {
  squircle: 'M54 18C84 18 90 24 90 54C90 84 84 90 54 90C24 90 18 84 18 54C18 24 24 18 54 18Z',
  circle: 'M18 54A36 36 0 1 0 90 54A36 36 0 1 0 18 54Z',
  square: 'M18 18H90V90H18Z',
};

const glyphSvg = (fill) => GLYPH.map((d) => `<path fill="${fill}" d="${d}"/>`).join('');

/** shape 으로 잘린 아이콘. pad 는 108 좌표 단위의 바깥 여백(투명). */
function iconSvg(px, shape, pad = 0) {
  const vb = `${18 - pad} ${18 - pad} ${72 + pad * 2} ${72 + pad * 2}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="${vb}">
<path fill="${BG}" d="${SHAPES[shape]}"/>${glyphSvg(FG)}</svg>`;
}

/** 적응형 아이콘 전경 레이어(108dp 전체, 투명 바탕). */
function foregroundSvg(px) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 108 108">${glyphSvg(FG)}</svg>`;
}

async function png(svg, out) {
  mkdirSync(dirname(out), { recursive: true });
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
}

function vectorXml(fill) {
  const paths = GLYPH.map((d) => `    <path\n        android:fillColor="${fill}"\n        android:pathData="${d}" />`).join('\n');
  return `<?xml version="1.0" encoding="utf-8"?>
<!-- scripts/gen-app-icons.mjs 가 생성 — 직접 고치지 말고 스크립트를 다시 돌린다 -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
${paths}
</vector>
`;
}

const ADAPTIVE = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@drawable/ic_themeal_foreground"/>
    <!-- 안드로이드 13+ 테마 아이콘: 알파만 쓰이고 색은 배경화면을 따른다 -->
    <monochrome android:drawable="@drawable/ic_themeal_monochrome"/>
</adaptive-icon>
`;

/** PNG 를 그대로 담는 ICO(Vista 이후 모든 브라우저가 읽는다). */
function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, buf }, i) => {
    const o = 6 + 16 * i;
    head.writeUInt8(size >= 256 ? 0 : size, o);
    head.writeUInt8(size >= 256 ? 0 : size, o + 1);
    head.writeUInt16LE(1, o + 4);
    head.writeUInt16LE(32, o + 6);
    head.writeUInt32LE(buf.length, o + 8);
    head.writeUInt32LE(offset, o + 12);
    offset += buf.length;
  });
  return Buffer.concat([head, ...images.map((x) => x.buf)]);
}

async function main() {
  const res = join(ROOT, 'android/app/src/main/res');
  const written = [];
  const put = (p, s) => {
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, s);
    written.push(p);
  };

  // ── 안드로이드: 적응형(API 26+) ──
  put(join(res, 'drawable/ic_themeal_foreground.xml'), vectorXml(FG));
  put(join(res, 'drawable/ic_themeal_monochrome.xml'), vectorXml('#FFFFFF'));
  put(join(res, 'mipmap-anydpi-v26/ic_launcher.xml'), ADAPTIVE);
  put(join(res, 'mipmap-anydpi-v26/ic_launcher_round.xml'), ADAPTIVE);
  put(
    join(res, 'values/ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG}</color>\n</resources>\n`,
  );

  // ── 안드로이드: 구형 런처(API 23~25)용 PNG. 전경 PNG 는 지금 참조되지 않지만 옛 로고가 남지 않게 함께 갈아 둔다 ──
  const DENSITY = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [name, f] of Object.entries(DENSITY)) {
    const dir = join(res, `mipmap-${name}`);
    await png(iconSvg(48 * f, 'squircle', 3), join(dir, 'ic_launcher.png'));
    await png(iconSvg(48 * f, 'circle', 3), join(dir, 'ic_launcher_round.png'));
    await png(foregroundSvg(108 * f), join(dir, 'ic_launcher_foreground.png'));
    written.push(`${dir}/ic_launcher{,_round,_foreground}.png`);
  }

  // ── 안드로이드: 스플래시 — Capacitor 기본 로고를 걷어낸 단색. 아이콘은 안드로이드 12+ 시스템 스플래시가 띄운다 ──
  for (const d of readdirSync(res).filter((x) => x.startsWith('drawable'))) {
    const p = join(res, d, 'splash.png');
    if (!existsSync(p)) continue;
    const { width, height } = await sharp(p).metadata();
    const tmp = p + '.tmp.png';
    await sharp({ create: { width, height, channels: 3, background: SPLASH_BG } }).png().toFile(tmp);
    renameSync(tmp, p);
    written.push(`${p} (${width}×${height})`);
  }

  // ── 웹·PWA ──
  const pub = join(ROOT, 'public');
  await png(iconSvg(192, 'squircle', 2), join(pub, 'icons/icon-192.png'));
  await png(iconSvg(512, 'squircle', 2), join(pub, 'icons/icon-512.png'));
  await png(iconSvg(512, 'square'), join(pub, 'icons/icon-maskable-512.png'));
  const fav = await Promise.all(
    [16, 32, 48, 64].map(async (size) => ({ size, buf: await sharp(Buffer.from(iconSvg(size, 'squircle'))).png().toBuffer() })),
  );
  writeFileSync(join(pub, 'favicon.ico'), ico(fav));
  written.push(join(pub, 'icons/icon-{192,512,maskable-512}.png'), join(pub, 'favicon.ico'));

  // ── 원본 도안(참조용 108dp 전체 레이어) ──
  put(
    join(ROOT, 'docs/brand/app-icon.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 108 108">\n` +
      `<!-- TheMeal 앱 아이콘 — 시안 A "밥 한 공기". 108dp 적응형 레이어 전체. scripts/gen-app-icons.mjs 가 생성 -->\n` +
      `<rect width="108" height="108" fill="${BG}"/>${glyphSvg(FG)}</svg>\n`,
  );

  for (const w of written) console.log('  ✓', w.replace(ROOT + '/', ''));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
