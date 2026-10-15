/**
 * Draw the app's icon: the letter ش on the app's blue, as resources/icon.png and resources/icon.ico.
 *
 *   npx electron scripts/make-icon.cjs
 */
const { app, BrowserWindow } = require('electron')
const { mkdirSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')

const root = join(__dirname, '..')
const font = pathToFileURL(join(root, 'node_modules/@fontsource-variable/vazirmatn/files/vazirmatn-arabic-wght-normal.woff2')).href
const page = `<!doctype html><meta charset="utf-8"><style>
@font-face { font-family: V; src: url('${font}'); font-weight: 100 900; }
html, body { margin: 0; background: transparent; overflow: hidden; }
.icon { width: 256px; height: 256px; border-radius: 56px; background: linear-gradient(160deg, #2a7299, #174560); display: grid; place-items: center; }
.icon span { font: 800 176px V; color: #f6f1e7; line-height: 1; margin-top: -34px; }
</style><div class="icon"><span>ش</span></div>`

/** An .ico file is a small table of sizes followed by the pictures themselves, here as PNGs. */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  let at = head.length
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + 16 * i
    head.writeUInt8(size === 256 ? 0 : size, e)
    head.writeUInt8(size === 256 ? 0 : size, e + 1)
    head.writeUInt16LE(1, e + 4)
    head.writeUInt16LE(32, e + 6)
    head.writeUInt32LE(data.length, e + 8)
    head.writeUInt32LE(at, e + 12)
    at += data.length
  })
  return Buffer.concat([head, ...pngs.map((p) => p.data)])
}

app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const file = join(tmpdir(), 'sher-sara-icon.html')
  writeFileSync(file, page, 'utf8')
  const win = new BrowserWindow({ show: false, width: 256, height: 256, useContentSize: true, frame: false, transparent: true, webPreferences: { offscreen: true } })
  await win.loadFile(file)
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 400)))')
  const image = await win.webContents.capturePage()
  mkdirSync(join(root, 'resources'), { recursive: true })
  const at = (size) => image.resize({ width: size, height: size, quality: 'best' }).toPNG()
  writeFileSync(join(root, 'resources/icon.png'), at(256))
  writeFileSync(join(root, 'resources/icon.ico'), ico([256, 64, 48, 32, 24, 16].map((size) => ({ size, data: at(size) }))))
  console.log('icon written', image.getSize())
  app.quit()
})
