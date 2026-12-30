/**
 * Wider same-shell comparison.
 * Libraries: @vuetify/v0, reka-ui, @ui-sdk/vue. Vue baseline subtracted for size.
 * Nuxt UI is a styled product and is not in this pass.
 * List open uses an in-page pointerdown+click. Dialog open uses a trusted
 * Playwright click because showModal() ignores an untrusted click.
 */
import { spawn } from 'node:child_process'
import { cpus, hostname } from 'node:os'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'
import { apps, indexHtml, mainTs, viteConfig } from './fixtures.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const chrome = process.env.CHROME || chromium.executablePath()
const fixturesDir = join(root, 'fixtures-wide')
const only = new Set((process.env.ONLY ?? '').split(',').filter(Boolean))

async function writeFixtures () {
  await mkdir(fixturesDir, { recursive: true })
  for (const [name, fixture] of Object.entries(apps)) {
    if (only.size && !only.has(name)) continue
    const dir = join(fixturesDir, name)
    await mkdir(join(dir, 'src'), { recursive: true })
    await writeFile(join(dir, 'index.html'), indexHtml)
    await writeFile(join(dir, 'vite.config.ts'), viteConfig)
    await writeFile(join(dir, 'src', 'App.vue'), fixture.source)
    await writeFile(join(dir, 'src', 'main.ts'), mainTs)
  }
}

function run (command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (chunk) => { out += chunk })
    child.stderr.on('data', (chunk) => { out += chunk })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve(out)
      else reject(new Error(command + ' failed in ' + cwd + '\n' + out.slice(-2500)))
    })
  })
}

async function filesOf (dir, extension) {
  const found = []
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...await filesOf(path, extension))
    else if (entry.name.endsWith(extension)) found.push(path)
  }
  return found
}

async function sizeOf (dir) {
  const result = { jsRaw: 0, jsGzip: 0, cssRaw: 0, cssGzip: 0, jsFiles: 0, cssFiles: 0 }
  for (const extension of ['js', 'css']) {
    for (const file of await filesOf(dir, '.' + extension)) {
      const contents = await readFile(file)
      const gzip = gzipSync(contents).byteLength
      if (extension === 'js') {
        result.jsRaw += contents.byteLength
        result.jsGzip += gzip
        result.jsFiles += 1
      } else {
        result.cssRaw += contents.byteLength
        result.cssGzip += gzip
        result.cssFiles += 1
      }
    }
  }
  return result
}

function serve (dir) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
  const server = createServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    let path = join(dir, decodeURIComponent(url.pathname))
    if (url.pathname === '/') path = join(dir, 'index.html')
    try {
      const contents = await readFile(path)
      response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream' })
      response.end(contents)
    } catch {
      response.writeHead(404)
      response.end('missing')
    }
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      resolve({ server, port: typeof address === 'object' && address ? address.port : 0 })
    })
  })
}

function median (values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2 === 0) return (sorted[mid - 1] + sorted[mid]) / 2
  return sorted[mid]
}

function summarize (samples, field) {
  const values = samples.map((sample) => sample[field]).filter((value) => value !== null && value !== undefined)
  if (!values.length) return null
  return Number(median(values).toFixed(2))
}

async function benchFixture (browser, name, fixture) {
  const dist = join(fixturesDir, name, 'dist')
  const { server, port } = await serve(dist)
  const cases = [
    { id: 'one', copies: 1, open: false },
    { id: 'fifty', copies: 50, open: false },
  ]
  if (fixture.openKind) cases.push({ id: 'open', copies: 1, open: true })
  const results = {}
  try {
    for (const item of cases) {
      const page = await browser.newPage()
      const messages = []
      page.on('pageerror', (error) => messages.push(String(error)))
      page.on('console', (message) => {
        if (message.type() === 'error') messages.push(message.text())
      })
      await page.goto('http://127.0.0.1:' + port + '/?count=100&copies=' + item.copies, { waitUntil: 'networkidle' })
      await page.waitForFunction(() => typeof window.__bench === 'function')
      const samples = []
      for (let index = 0; index < 12; index++) {
        if (item.open && fixture.openKind === 'dialog') {
          const mounted = await page.evaluate(() => window.__bench(null))
          await page.evaluate(() => window.__mark())
          await page.locator('[data-bench="root"] button').first().click({ timeout: 1500 }).catch((error) => {
            messages.push(String(error).slice(0, 200))
          })
          await page.waitForFunction(() => {
            return [...document.querySelectorAll('[role="dialog"]')].some((element) => {
              return element instanceof HTMLElement && element.getClientRects().length > 0
            })
          }, { timeout: 1000 }).catch(() => {})
          const read = await page.evaluate(() => window.__read())
          samples.push({
            mounted: mounted.mounted,
            opened: read.opened,
            closed: mounted.closed,
            after: { roots: read.roots, options: read.options, dialogs: read.dialogs, panels: read.panels, text: read.text },
            errors: mounted.errors.concat(read.errors),
          })
        } else {
          const sample = await page.evaluate((openKind) => window.__bench(openKind), item.open ? fixture.openKind : null)
          samples.push(sample)
        }
      }
      const timed = samples.slice(2)
      const last = timed[timed.length - 1]
      results[item.id] = {
        mountMs: summarize(timed, 'mounted'),
        mountSamples: timed.map((sample) => Number(sample.mounted.toFixed(2))),
        openMs: item.open ? summarize(timed, 'opened') : null,
        openSamples: item.open ? timed.map((sample) => sample.opened === null ? null : Number(sample.opened.toFixed(2))) : null,
        roots: last.closed.roots,
        closedOptions: last.closed.options,
        openOptions: last.after.options,
        closedDialogs: last.closed.dialogs,
        openDialogs: last.after.dialogs,
        closedPanels: last.closed.panels,
        openPanels: last.after.panels,
        sliders: last.closed.sliders,
        checks: last.closed.checks,
        tabs: last.closed.tabs,
        errors: [...new Set(timed.flatMap((sample) => sample.errors).concat(messages))].slice(0, 8),
        text: last.after.text,
        openMethod: item.open ? (fixture.openKind === 'dialog' ? 'playwright-click' : fixture.openKind) : null,
      }
      await page.close()
    }
  } finally {
    server.close()
  }
  return results
}

async function versionOf (name) {
  const file = join(root, 'node_modules', name, 'package.json')
  return JSON.parse(await readFile(file, 'utf8')).version
}

await writeFixtures()

const names = Object.keys(apps).filter((name) => !only.size || only.has(name))
const built = {}
for (const name of names) {
  process.stdout.write('build ' + name + '\n')
  try {
    await run(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], join(fixturesDir, name))
    built[name] = { ok: true, ...(await sizeOf(join(fixturesDir, name, 'dist'))) }
  } catch (error) {
    built[name] = { ok: false, error: String(error).slice(-1500) }
    process.stdout.write(String(error).slice(-600) + '\n')
  }
}

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})
const runtime = {}
try {
  for (const name of names) {
    if (!apps[name].runtime || !built[name]?.ok) continue
    process.stdout.write('bench ' + name + '\n')
    try {
      runtime[name] = await benchFixture(browser, name, apps[name])
    } catch (error) {
      runtime[name] = { error: String(error).slice(-1500) }
      process.stdout.write(String(error).slice(-600) + '\n')
    }
  }
} finally {
  await browser.close()
}

const vueGzip = built.vue?.jsGzip ?? 0
for (const [name, row] of Object.entries(built)) {
  if (row.ok) row.jsGzipDelta = row.jsGzip - vueGzip
}

const report = {
  measuredAt: new Date().toISOString(),
  node: process.version,
  host: hostname(),
  cpu: cpus()[0]?.model ?? '',
  cores: cpus().length,
  chrome,
  versions: {
    vue: await versionOf('vue'),
    v0: await versionOf('@vuetify/v0'),
    reka: await versionOf('reka-ui'),
    sdk: await versionOf('@ui-sdk/vue'),
    core: await versionOf('@ui-sdk/core'),
  },
  note: 'Per-file gzip summed. Delta is fixture JS gzip minus the Vue-only button page. Transitions forced off. 12 samples, first 2 dropped, median of 10. Select opens with an in-page pointerdown+click and waits for 100 role=option. Combobox focuses the input, clicks it, and sends ArrowDown, then waits for 100 role=option. Dialog opens with a trusted Playwright click and waits for a visible role=dialog. This machine is not the v0 reference bench host. Reka has no Button component, so that row is v0 and UI SDK only. The all page mounts one of each control, with Select and Combobox holding 100 items.',
  built,
  runtime,
}
await writeFile(join(root, 'results-wide.json'), JSON.stringify(report, null, 2))
process.stdout.write('wrote results-wide.json\n')
