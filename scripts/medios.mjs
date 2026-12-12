#!/usr/bin/env node
/**
 * Levanta el servidor de medios LiveKit en modo desarrollo, SIN Docker.
 *
 * - Descarga una sola vez el ejecutable oficial de GitHub (livekit/livekit),
 *   verifica su SHA-256 contra los valores fijados abajo y lo guarda en
 *   .ronda-demo/bin/.
 * - Lo ejecuta con `--dev`: claves de desarrollo (devkey / secret), puerto 7880.
 * - Se detiene con Ctrl+C. No queda nada corriendo en segundo plano.
 *
 * En macOS no hay binario publicado: instalalo con `brew install livekit`
 * y este script lo usa si está en el PATH.
 */
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, chmodSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import path from "node:path";

const VERSION = "1.14.0";
// Fuente: https://github.com/livekit/livekit/releases/download/v1.14.0/checksums.txt
const SHA256 = {
  "linux_amd64.tar.gz": "9e1e8fccab70d0b5c0c9a507e94d0935fa8aead7aeef9bb4140a1127a1af793b",
  "linux_arm64.tar.gz": "30938fd4ffbee4d9e828e5c411342d7d3c9babe4dc0313b6046400ef7c4908c5",
  "windows_amd64.zip": "9cb9013805b0f44dc03407661a966880decc49b360c62d140357ab6b09842d1e",
  "windows_arm64.zip": "ac927580bd1c47d6e1b58e4ee999237be20dd337a17d6b1fb005cefbe5113665",
};

const binDir = path.resolve(".ronda-demo", "bin", VERSION);
const exe = process.platform === "win32" ? "livekit-server.exe" : "livekit-server";

function onPath() {
  const r = spawnSync(process.platform === "win32" ? "where" : "which", ["livekit-server"], { encoding: "utf8" });
  return r.status === 0 ? r.stdout.split(/\r?\n/)[0].trim() : null;
}

async function download() {
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "amd64" : null;
  const os = process.platform === "win32" ? "windows" : process.platform === "linux" ? "linux" : null;
  const ext = os === "windows" ? "zip" : "tar.gz";
  const key = `${os}_${arch}.${ext}`;
  if (!os || !arch || !SHA256[key]) {
    console.error(`No hay binario publicado para ${process.platform}/${process.arch}.`);
    if (process.platform === "darwin") console.error("En macOS: brew install livekit  y volvé a correr npm run medios");
    process.exit(1);
  }
  mkdirSync(binDir, { recursive: true });
  const file = path.join(binDir, `livekit_${VERSION}_${key}`);
  const url = `https://github.com/livekit/livekit/releases/download/v${VERSION}/livekit_${VERSION}_${key}`;
  console.log(`Descargando LiveKit ${VERSION} (${key})…`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Descarga fallida: HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
  const sum = createHash("sha256").update(readFileSync(file)).digest("hex");
  if (sum !== SHA256[key]) throw new Error(`SHA-256 no coincide (${sum}). Se descarta el archivo.`);
  console.log("Verificado (SHA-256). Extrayendo…");
  // tar viene con Linux y con Windows 10+ (bsdtar, que también abre .zip).
  const r = spawnSync("tar", ["-xf", file, "-C", binDir], { stdio: "inherit" });
  if (r.status !== 0) throw new Error("No se pudo extraer el archivo");
  if (process.platform !== "win32") chmodSync(path.join(binDir, exe), 0o755);
}

async function main() {
  let bin = onPath();
  if (!bin) {
    bin = path.join(binDir, exe);
    if (!existsSync(bin)) await download();
  }
  console.log(`\nServidor de medios: ws://localhost:7880  (claves de desarrollo: devkey / secret)`);
  console.log("Ctrl+C para detenerlo.\n");
  const child = spawn(bin, ["--dev", "--bind", "0.0.0.0"], { stdio: "inherit" });
  const stop = () => child.kill("SIGINT");
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  child.on("exit", (code) => process.exit(code ?? 0));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
