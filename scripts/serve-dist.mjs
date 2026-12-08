/**
 * scripts/serve-dist.mjs — `dist/` klasörünü sade bir HTTP sunucusuyla servis eder.
 *
 * Vite'ın preview sunucusu esbuild alt süreci başlattığı için kısıtlı
 * ortamlarda `spawn EPERM` verebiliyor; bu betik hiçbir alt süreç
 * başlatmaz, yalnızca statik dosya sunar (görsel doğrulama içindir).
 *
 * Kullanım: node scripts/serve-dist.mjs [port]
 */

import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const port = Number(process.argv[2]) || 4173

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.map': 'application/json; charset=utf-8'
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0])
  let filePath = path.join(root, urlPath === '/' ? 'index.html' : urlPath)

  // Dizin kaçışını engelle
  if (!filePath.startsWith(root)) {
    res.writeHead(403).end('Forbidden')
    return
  }

  fs.stat(filePath, (err, st) => {
    if (err || st.isDirectory()) {
      filePath = path.join(root, 'index.html')
    }
    fs.readFile(filePath, (err2, data) => {
      if (err2) {
        res.writeHead(404).end('Not found')
        return
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      })
      res.end(data)
    })
  })
})

server.listen(port, '127.0.0.1', () => {
  console.log(`dist sunuluyor: http://127.0.0.1:${port}/`)
})
