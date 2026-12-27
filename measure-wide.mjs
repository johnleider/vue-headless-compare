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

const root = dirname(fileURLToPath(import.meta.url))
const chrome = process.env.CHROME || chromium.executablePath()
const fixturesDir = join(root, 'fixtures-wide')
const only = new Set((process.env.ONLY ?? '').split(',').filter(Boolean))

const indexHtml = `<!doctype html>
<html>
<head>
  <meta charset="UTF-8">
  <title>cmp</title>
  <style>
    *, *::before, *::after { animation: none !important; transition: none !important; }
  </style>
</head>
<body>
  <div id="app"></div>
  <script type="module" src="/src/main.ts"></script>
</body>
</html>
`

const viteConfig = `import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: { sourcemap: false, cssCodeSplit: false, minify: 'esbuild' },
})
`

const mainTs = `import { createApp, h, nextTick, ref } from 'vue'
import App from './App.vue'

const params = new URLSearchParams(location.search)
const count = Number(params.get('count') ?? 100)
const copies = Number(params.get('copies') ?? 1)
const show = ref(false)

const app = createApp({
  setup () {
    return () => h(App, { show: show.value, count, copies })
  },
})

const errors = []
app.config.errorHandler = (error) => {
  errors.push(error instanceof Error ? error.message : String(error))
}
window.addEventListener('error', (event) => {
  errors.push(String(event.message))
})

app.mount('#app')

async function settle () {
  await nextTick()
  await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
}

function snapshot () {
  const dialogs = [...document.querySelectorAll('[role="dialog"]')].filter((element) => {
    return element instanceof HTMLElement && element.getClientRects().length > 0
  }).length
  return {
    roots: document.querySelectorAll('[data-bench="root"]').length,
    options: document.querySelectorAll('[role="option"]').length,
    dialogs,
    panels: document.querySelectorAll('[data-bench="panel"]').length,
    sliders: document.querySelectorAll('[role="slider"]').length,
    checks: document.querySelectorAll('[role="checkbox"]').length,
    tabs: document.querySelectorAll('[role="tab"]').length,
    text: document.body.innerText.slice(0, 160),
  }
}

window.__bench = async (openKind) => {
  show.value = false
  await nextTick()
  const t0 = performance.now()
  show.value = true
  await settle()
  const mounted = performance.now() - t0
  const closed = snapshot()
  let opened = null
  let after = closed
  if (openKind === 'options') {
    const trigger = document.querySelector('[data-bench="root"]')?.querySelector('[role="combobox"], button')
    const t1 = performance.now()
    if (trigger instanceof HTMLElement) {
      trigger.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: 'mouse',
        pointerId: 1,
      }))
      trigger.click()
    }
    const deadline = performance.now() + 1000
    let view = closed
    while (performance.now() < deadline) {
      await settle()
      view = snapshot()
      if (view.options >= count) break
    }
    opened = performance.now() - t1
    after = view
  }
  if (openKind === 'combobox') {
    const input = document.querySelector('[role="combobox"]')
    const t1 = performance.now()
    if (input instanceof HTMLElement) {
      input.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        pointerType: 'mouse',
        pointerId: 1,
      }))
      input.focus()
      input.click()
      input.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        code: 'ArrowDown',
        bubbles: true,
        cancelable: true,
      }))
    }
    const deadline = performance.now() + 1000
    let view = closed
    while (performance.now() < deadline) {
      await settle()
      view = snapshot()
      if (view.options >= count) break
    }
    opened = performance.now() - t1
    after = view
  }
  return { mounted, opened, closed, after, errors: errors.slice() }
}

window.__mark = () => {
  window.__openStart = performance.now()
}

window.__read = () => {
  return {
    opened: performance.now() - (window.__openStart ?? performance.now()),
    ...snapshot(),
    errors: errors.slice(),
  }
}
`

function page (script, body) {
  return `<script setup lang="ts">
${script}
</script>
<template>
  <template v-if="props.show">
    <div v-for="copy in copies" :key="copy" data-bench="root">
${body}
    </div>
  </template>
</template>
`
}

const itemsScript = `const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = Array.from({ length: props.count }, (_, index) => ({
  id: 'item-' + index,
  label: 'Item ' + index,
}))`

const plainScript = `const props = defineProps<{ show: boolean, count: number, copies: number }>()`

const tabsBody = {
  v0: `      <Tabs.Root model-value="one">
        <Tabs.List label="Sections">
          <Tabs.Item value="one">One</Tabs.Item>
          <Tabs.Item value="two">Two</Tabs.Item>
          <Tabs.Item value="three">Three</Tabs.Item>
        </Tabs.List>
        <Tabs.Panel value="one">Panel one</Tabs.Panel>
        <Tabs.Panel value="two">Panel two</Tabs.Panel>
        <Tabs.Panel value="three">Panel three</Tabs.Panel>
      </Tabs.Root>`,
  reka: `      <TabsRoot default-value="one">
        <TabsList aria-label="Sections">
          <TabsTrigger value="one">One</TabsTrigger>
          <TabsTrigger value="two">Two</TabsTrigger>
          <TabsTrigger value="three">Three</TabsTrigger>
        </TabsList>
        <TabsContent value="one">Panel one</TabsContent>
        <TabsContent value="two">Panel two</TabsContent>
        <TabsContent value="three">Panel three</TabsContent>
      </TabsRoot>`,
  sdk: `      <Tabs default-value="one">
        <TabsList aria-label="Sections">
          <TabsTab value="one">One</TabsTab>
          <TabsTab value="two">Two</TabsTab>
          <TabsTab value="three">Three</TabsTab>
        </TabsList>
        <TabsPanel value="one">Panel one</TabsPanel>
        <TabsPanel value="two">Panel two</TabsPanel>
        <TabsPanel value="three">Panel three</TabsPanel>
      </Tabs>`,
}

const dialogBody = {
  v0: `      <Dialog.Root>
        <Dialog.Activator>Open</Dialog.Activator>
        <Dialog.Content data-bench="panel">
          <Dialog.Title>Title</Dialog.Title>
          <Dialog.Description>Body</Dialog.Description>
          <Dialog.Close>Close</Dialog.Close>
        </Dialog.Content>
      </Dialog.Root>`,
  reka: `      <DialogRoot>
        <DialogTrigger>Open</DialogTrigger>
        <DialogPortal>
          <DialogOverlay />
          <DialogContent data-bench="panel">
            <DialogTitle>Title</DialogTitle>
            <DialogDescription>Body</DialogDescription>
            <DialogClose>Close</DialogClose>
          </DialogContent>
        </DialogPortal>
      </DialogRoot>`,
  sdk: `      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent data-bench="panel">
          <DialogTitle>Title</DialogTitle>
          <DialogDescription>Body</DialogDescription>
          <DialogClose>Close</DialogClose>
        </DialogContent>
      </Dialog>`,
}

const selectBody = {
  v0: `      <Select.Root>
        <Select.Activator>
          <Select.Value />
          <Select.Placeholder>Pick</Select.Placeholder>
        </Select.Activator>
        <Select.Content data-bench="panel">
          <Select.Item v-for="item in items" :key="item.id" :id="item.id" :value="item.label">
            {{ item.label }}
          </Select.Item>
        </Select.Content>
      </Select.Root>`,
  reka: `      <SelectRoot>
        <SelectTrigger>
          <SelectValue placeholder="Pick" />
        </SelectTrigger>
        <SelectPortal>
          <SelectContent data-bench="panel">
            <SelectViewport>
              <SelectItem v-for="item in items" :key="item.id" :value="item.label">
                <SelectItemText>{{ item.label }}</SelectItemText>
              </SelectItem>
            </SelectViewport>
          </SelectContent>
        </SelectPortal>
      </SelectRoot>`,
  sdk: `      <Select placeholder="Pick">
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent data-bench="panel">
          <SelectItem v-for="item in items" :key="item.id" :value="item.label">
            {{ item.label }}
          </SelectItem>
        </SelectContent>
      </Select>`,
}

const comboboxBody = {
  v0: `      <Combobox.Root>
        <Combobox.Activator>
          <Combobox.Control placeholder="Pick" />
        </Combobox.Activator>
        <Combobox.Content data-bench="panel">
          <Combobox.Item v-for="item in items" :key="item.id" :id="item.id" :value="item.label">
            {{ item.label }}
          </Combobox.Item>
        </Combobox.Content>
      </Combobox.Root>`,
  reka: `      <ComboboxRoot>
        <ComboboxAnchor>
          <ComboboxInput placeholder="Pick" />
          <ComboboxTrigger>Open</ComboboxTrigger>
        </ComboboxAnchor>
        <ComboboxPortal>
          <ComboboxContent data-bench="panel">
            <ComboboxViewport>
              <ComboboxItem v-for="item in items" :key="item.id" :value="item.label">
                {{ item.label }}
              </ComboboxItem>
            </ComboboxViewport>
          </ComboboxContent>
        </ComboboxPortal>
      </ComboboxRoot>`,
  sdk: `      <Combobox>
        <ComboboxInput placeholder="Pick" />
        <ComboboxTrigger>Open</ComboboxTrigger>
        <ComboboxContent data-bench="panel">
          <ComboboxList>
            <ComboboxItem v-for="item in items" :key="item.id" :value="item.id" :label="item.label">
              {{ item.label }}
            </ComboboxItem>
          </ComboboxList>
        </ComboboxContent>
      </Combobox>`,
}

const checkboxBody = {
  v0: `      <Checkbox.Root>
        <Checkbox.Indicator />
      </Checkbox.Root>`,
  reka: `      <CheckboxRoot>
        <CheckboxIndicator />
      </CheckboxRoot>`,
  sdk: `      <Checkbox>
        <CheckboxIndicator />
      </Checkbox>`,
}

const sliderBody = {
  v0: `      <Slider.Root :model-value="[40]" :min="0" :max="100">
        <Slider.Track>
          <Slider.Range />
        </Slider.Track>
        <Slider.Thumb aria-label="Value" />
      </Slider.Root>`,
  reka: `      <SliderRoot :default-value="[40]" :max="100" :step="1">
        <SliderTrack>
          <SliderRange />
        </SliderTrack>
        <SliderThumb aria-label="Value" />
      </SliderRoot>`,
  sdk: `      <Slider :default-value="40">
        <SliderControl>
          <SliderTrack>
            <SliderIndicator />
            <SliderThumb aria-label="Value" />
          </SliderTrack>
        </SliderControl>
      </Slider>`,
}

const buttonBody = {
  v0: `      <Button.Root>Button</Button.Root>`,
  sdk: `      <Button>Button</Button>`,
  vue: `      <button type="button">Button</button>`,
}

const imports = {
  vue: '',
  v0: {
    button: `import { Button } from '@vuetify/v0'`,
    select: `import { Select } from '@vuetify/v0'`,
    dialog: `import { Dialog } from '@vuetify/v0'`,
    tabs: `import { Tabs } from '@vuetify/v0'`,
    combobox: `import { Combobox } from '@vuetify/v0'`,
    checkbox: `import { Checkbox } from '@vuetify/v0'`,
    slider: `import { Slider } from '@vuetify/v0'`,
    all: `import { Button, Checkbox, Combobox, Dialog, Select, Slider, Tabs } from '@vuetify/v0'`,
  },
  reka: {
    select: `import { SelectContent, SelectItem, SelectItemText, SelectPortal, SelectRoot, SelectTrigger, SelectValue, SelectViewport } from 'reka-ui'`,
    dialog: `import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger } from 'reka-ui'`,
    tabs: `import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'`,
    combobox: `import { ComboboxAnchor, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxPortal, ComboboxRoot, ComboboxTrigger, ComboboxViewport } from 'reka-ui'`,
    checkbox: `import { CheckboxIndicator, CheckboxRoot } from 'reka-ui'`,
    slider: `import { SliderRange, SliderRoot, SliderThumb, SliderTrack } from 'reka-ui'`,
    all: `import { CheckboxIndicator, CheckboxRoot, ComboboxAnchor, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxPortal, ComboboxRoot, ComboboxTrigger, ComboboxViewport, DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger, SelectContent, SelectItem, SelectItemText, SelectPortal, SelectRoot, SelectTrigger, SelectValue, SelectViewport, SliderRange, SliderRoot, SliderThumb, SliderTrack, TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'`,
  },
  sdk: {
    button: `import { Button } from '@ui-sdk/vue/button'`,
    select: `import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@ui-sdk/vue/select'`,
    dialog: `import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@ui-sdk/vue/dialog'`,
    tabs: `import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/vue/tabs'`,
    combobox: `import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from '@ui-sdk/vue/combobox'`,
    checkbox: `import { Checkbox, CheckboxIndicator } from '@ui-sdk/vue/checkbox'`,
    slider: `import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/vue/slider'`,
    all: `import { Button } from '@ui-sdk/vue/button'
import { Checkbox, CheckboxIndicator } from '@ui-sdk/vue/checkbox'
import { Combobox, ComboboxContent, ComboboxInput, ComboboxItem, ComboboxList, ComboboxTrigger } from '@ui-sdk/vue/combobox'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@ui-sdk/vue/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@ui-sdk/vue/select'
import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from '@ui-sdk/vue/slider'
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/vue/tabs'`,
  },
}

function widget (lib, kind) {
  const bodies = { select: selectBody, dialog: dialogBody, tabs: tabsBody, combobox: comboboxBody, checkbox: checkboxBody, slider: sliderBody, button: buttonBody }
  return bodies[kind][lib]
}

function allBody (lib) {
  return [widget(lib, 'button'), widget(lib, 'checkbox'), widget(lib, 'slider'), widget(lib, 'tabs'), widget(lib, 'dialog'), widget(lib, 'select'), widget(lib, 'combobox')].filter(Boolean).join('\n')
}

const specs = [
  ['vue', 'button', null, ''],
  ['v0', 'button', null, ''],
  ['sdk', 'button', null, ''],
  ['v0', 'checkbox', null, ''],
  ['reka', 'checkbox', null, ''],
  ['sdk', 'checkbox', null, ''],
  ['v0', 'slider', null, ''],
  ['reka', 'slider', null, ''],
  ['sdk', 'slider', null, ''],
  ['v0', 'tabs', null, ''],
  ['reka', 'tabs', null, ''],
  ['sdk', 'tabs', null, ''],
  ['v0', 'dialog', 'dialog', ''],
  ['reka', 'dialog', 'dialog', ''],
  ['sdk', 'dialog', 'dialog', ''],
  ['v0', 'select', 'options', ''],
  ['reka', 'select', 'options', ''],
  ['sdk', 'select', 'options', ''],
  ['v0', 'combobox', 'combobox', ''],
  ['reka', 'combobox', 'combobox', ''],
  ['sdk', 'combobox', 'combobox', ''],
  ['v0', 'all', null, ''],
  ['reka', 'all', null, ''],
  ['sdk', 'all', null, ''],
]

const apps = {}
for (const [lib, kind, openKind] of specs) {
  const name = lib === 'vue' ? 'vue' : lib + '-' + kind
  const script = lib === 'vue'
    ? plainScript
    : (kind === 'select' || kind === 'combobox' || kind === 'all' ? itemsScript : plainScript)
  const header = lib === 'vue' ? '' : imports[lib][kind]
  const body = kind === 'all' ? allBody(lib) : widget(lib, kind)
  apps[name] = {
    openKind,
    runtime: true,
    source: page(header + '\n' + script, body),
  }
}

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
