/**
 * scripts/run-vite.mjs
 *
 * Vite'ı, esbuild'ı rahatsız eden sistem geçici dizininden bağımsız çalıştırır.
 *
 * Neden: bazı Windows makinelerinde `%TEMP%` (AppData\Local\Temp) içindeki
 * esbuild geçici dosyaları silinemiyor ve build
 * "remove ...\Temp\esbuild-xxxx: Erişim engellendi" hatasıyla düşüyor.
 * Bu sarmalayıcı TMP/TEMP'i proje içindeki `.tmp/` dizinine yönlendirir ve
 * platforma özgü esbuild ikilisini açıkça gösterir.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const tmpDir = join(root, '.tmp')
if (!existsSync(tmpDir)) mkdirSync(tmpDir, { recursive: true })

const esbuildBin = join(root, 'node_modules', '@esbuild', 'win32-x64', 'esbuild.exe')

const env = {
  ...process.env,
  TMP: tmpDir,
  TEMP: tmpDir
}
if (existsSync(esbuildBin)) env.ESBUILD_BINARY_PATH = esbuildBin

const args = process.argv.slice(2)
const viteBin = join(root, 'node_modules', 'vite', 'bin', 'vite.js')

const child = spawn(process.execPath, [viteBin, ...args], {
  cwd: root,
  env,
  stdio: 'inherit'
})

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 0)
})
