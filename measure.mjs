/**
 * Same-shell comparison: Vite production build + Chromium mount.
 * Vue is inside every bundle. Library cost is (fixture gzip − vue-only gzip).
 * Nuxt UI's own published page numbers include the Nuxt runtime and are not used here.
 */
import { spawn } from 'node:child_process'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright'

const root = dirname(fileURLToPath(import.meta.url))
const chrome = process.env.CHROME || chromium.executablePath()
const fixturesDir = join(root, 'fixtures')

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

const viteBase = `import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
`

function viteConfig (nuxt) {
  if (!nuxt) {
    return `${viteBase}
export default defineConfig({
  plugins: [vue()],
  build: { sourcemap: false, cssCodeSplit: false, minify: 'esbuild' },
})
`
  }
  return `${viteBase}import ui from '@nuxt/ui/vite'

export default defineConfig({
  plugins: [vue(), ui({
    dts: false,
    router: false,
    experimental: { componentDetection: true },
  })],
  build: { sourcemap: false, cssCodeSplit: false, minify: 'esbuild' },
})
`
}

const mainPlain = `import { createApp, h, nextTick, ref } from 'vue'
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

window.__bench = async (open) => {
  show.value = false
  await nextTick()
  const t0 = performance.now()
  show.value = true
  await settle()
  const mounted = performance.now() - t0
  const closedOptions = document.querySelectorAll('[role="option"]').length
  const combos = document.querySelectorAll('[role="combobox"]').length
  let opened = null
  let openOptions = closedOptions
  if (open) {
    const trigger = document.querySelector('[role="combobox"], button')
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
    let n = closedOptions
    while (performance.now() < deadline) {
      await settle()
      n = document.querySelectorAll('[role="option"]').length
      if (n >= count) break
    }
    opened = performance.now() - t1
    openOptions = n
  }
  return {
    mounted,
    opened,
    closedOptions,
    openOptions,
    combos,
    errors: errors.slice(),
    text: document.body.innerText.slice(0, 180),
  }
}
`

const mainNuxt = `import './main.css'
import { createApp, h, nextTick, ref } from 'vue'
import ui from '@nuxt/ui/vue-plugin'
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

app.use(ui)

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

window.__bench = async (open) => {
  show.value = false
  await nextTick()
  const t0 = performance.now()
  show.value = true
  await settle()
  const mounted = performance.now() - t0
  const closedOptions = document.querySelectorAll('[role="option"]').length
  const combos = document.querySelectorAll('[role="combobox"]').length
  let opened = null
  let openOptions = closedOptions
  if (open) {
    const trigger = document.querySelector('[role="combobox"], button')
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
    let n = closedOptions
    while (performance.now() < deadline) {
      await settle()
      n = document.querySelectorAll('[role="option"]').length
      if (n >= count) break
    }
    opened = performance.now() - t1
    openOptions = n
  }
  return {
    mounted,
    opened,
    closedOptions,
    openOptions,
    combos,
    errors: errors.slice(),
    text: document.body.innerText.slice(0, 180),
  }
}
`

const apps = {
  vue: {
    nuxt: false,
    runtime: false,
    source: `<script setup lang="ts">
defineProps<{ show: boolean, count?: number, copies?: number }>()
</script>
<template>
  <button v-if="show" type="button">Button</button>
</template>
`,
  },
  'v0-button': {
    nuxt: false,
    runtime: false,
    source: `<script setup lang="ts">
import { Button } from '@vuetify/v0'
defineProps<{ show: boolean, count?: number, copies?: number }>()
</script>
<template>
  <Button.Root v-if="show">Button</Button.Root>
</template>
`,
  },
  'v0-select': {
    nuxt: false,
    runtime: true,
    source: `<script setup lang="ts">
import { Select } from '@vuetify/v0'
const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = Array.from({ length: props.count }, (_, index) => ({
  id: 'item-' + index,
  label: 'Item ' + index,
}))
</script>
<template>
  <Select.Root v-if="props.show" v-for="copy in copies" :key="copy">
    <Select.Activator>
      <Select.Value />
      <Select.Placeholder>Pick</Select.Placeholder>
    </Select.Activator>
    <Select.Content>
      <Select.Item
        v-for="item in items"
        :key="item.id"
        :id="item.id"
        :value="item.label"
      >
        {{ item.label }}
      </Select.Item>
    </Select.Content>
  </Select.Root>
</template>
`,
  },
  'reka-select': {
    nuxt: false,
    runtime: true,
    source: `<script setup lang="ts">
import {
  SelectContent,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui'
const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = Array.from({ length: props.count }, (_, index) => 'Item ' + index)
</script>
<template>
  <SelectRoot v-if="props.show" v-for="copy in copies" :key="copy">
    <SelectTrigger>
      <SelectValue placeholder="Pick" />
    </SelectTrigger>
    <SelectPortal>
      <SelectContent>
        <SelectViewport>
          <SelectItem v-for="item in items" :key="item" :value="item">
            <SelectItemText>{{ item }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
`,
  },
  'sdk-button': {
    nuxt: false,
    runtime: false,
    source: `<script setup lang="ts">
import { Button } from '@ui-sdk/vue/button'
defineProps<{ show: boolean, count?: number, copies?: number }>()
</script>
<template>
  <Button v-if="show">Button</Button>
</template>
`,
  },
  'sdk-select': {
    nuxt: false,
    runtime: true,
    source: `<script setup lang="ts">
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ui-sdk/vue/select'
const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = Array.from({ length: props.count }, (_, index) => 'Item ' + index)
</script>
<template>
  <Select v-if="props.show" v-for="copy in copies" :key="copy" placeholder="Pick">
    <SelectTrigger>
      <SelectValue />
    </SelectTrigger>
    <SelectContent>
      <SelectItem v-for="item in items" :key="item" :value="item">
        {{ item }}
      </SelectItem>
    </SelectContent>
  </Select>
</template>
`,
  },
  'nuxt-button': {
    nuxt: true,
    runtime: false,
    source: `<script setup lang="ts">
defineProps<{ show: boolean, count?: number, copies?: number }>()
</script>
<template>
  <UApp>
    <UButton v-if="show" label="Button" />
  </UApp>
</template>
`,
  },
  'nuxt-select': {
    nuxt: true,
    runtime: true,
    source: `<script setup lang="ts">
const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = Array.from({ length: props.count }, (_, index) => ({
  label: 'Item ' + index,
  value: 'item-' + index,
}))
</script>
<template>
  <UApp>
    <USelect
      v-if="props.show"
      v-for="copy in copies"
      :key="copy"
      :items="items"
      placeholder="Pick"
    />
  </UApp>
</template>
`,
  },
  'nuxt-select-menu': {
    nuxt: true,
    runtime: true,
    source: `<script setup lang="ts">
const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = Array.from({ length: props.count }, (_, index) => ({
  label: 'Item ' + index,
  value: 'item-' + index,
}))
</script>
<template>
  <UApp>
    <USelectMenu
      v-if="props.show"
      v-for="copy in copies"
      :key="copy"
      :items="items"
      placeholder="Pick"
    />
  </UApp>
</template>
`,
  },
}

async function writeFixtures () {
  await mkdir(fixturesDir, { recursive: true })
  for (const [name, fixture] of Object.entries(apps)) {
    const dir = join(fixturesDir, name)
    await mkdir(join(dir, 'src'), { recursive: true })
    await writeFile(join(dir, 'index.html'), indexHtml)
    await writeFile(join(dir, 'vite.config.ts'), viteConfig(fixture.nuxt))
    await writeFile(join(dir, 'src', 'App.vue'), fixture.source)
    await writeFile(join(dir, 'src', 'main.ts'), fixture.nuxt ? mainNuxt : mainPlain)
    if (fixture.nuxt) {
      await writeFile(join(dir, 'src', 'main.css'), '@import "tailwindcss";\n@import "@nuxt/ui";\n')
    }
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
      else reject(new Error(command + ' ' + args.join(' ') + ' failed in ' + cwd + '\\n' + out.slice(-4000)))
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
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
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

async function benchFixture (name) {
  const dist = join(fixturesDir, name, 'dist')
  const { server, port } = await serve(dist)
  const browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  const cases = [
    { id: 'one-closed', copies: 1, open: false },
    { id: 'fifty-closed', copies: 50, open: false },
    { id: 'one-open', copies: 1, open: true },
  ]
  const results = {}
  try {
    for (const item of cases) {
      const page = await browser.newPage()
      const messages = []
      page.on('pageerror', (error) => messages.push(String(error)))
      page.on('console', (message) => {
        if (message.type() === 'error') messages.push(message.text())
      })
      const query = '?count=100&copies=' + item.copies
      await page.goto('http://127.0.0.1:' + port + '/' + query, { waitUntil: 'networkidle' })
      await page.waitForFunction(() => typeof window.__bench === 'function')
      const samples = []
      for (let index = 0; index < 12; index++) {
        const sample = await page.evaluate((open) => window.__bench(open), item.open)
        samples.push(sample)
      }
      const timed = samples.slice(2)
      results[item.id] = {
        mountMs: Number(median(timed.map((sample) => sample.mounted)).toFixed(2)),
        mountSamples: timed.map((sample) => Number(sample.mounted.toFixed(2))),
        openMs: item.open ? Number(median(timed.map((sample) => sample.opened ?? 0)).toFixed(2)) : null,
        openSamples: item.open ? timed.map((sample) => Number((sample.opened ?? 0).toFixed(2))) : null,
        closedOptions: timed[timed.length - 1].closedOptions,
        openOptions: timed[timed.length - 1].openOptions,
        combos: timed[timed.length - 1].combos,
        errors: [...new Set(timed.flatMap((sample) => sample.errors).concat(messages))].slice(0, 6),
        text: timed[timed.length - 1].text,
      }
      await page.close()
    }
  } finally {
    await browser.close()
    server.close()
  }
  return results
}

await writeFixtures()

const built = {}
for (const name of Object.keys(apps)) {
  process.stdout.write('build ' + name + '\\n')
  try {
    await run(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], join(fixturesDir, name))
    built[name] = { ok: true, ...(await sizeOf(join(fixturesDir, name, 'dist'))) }
  } catch (error) {
    built[name] = { ok: false, error: String(error).slice(-1500) }
    process.stdout.write(String(error).slice(-800) + '\\n')
  }
}

const runtime = {}
for (const [name, fixture] of Object.entries(apps)) {
  if (!fixture.runtime || !built[name]?.ok) continue
  process.stdout.write('bench ' + name + '\\n')
  try {
    runtime[name] = await benchFixture(name)
  } catch (error) {
    runtime[name] = { error: String(error).slice(-1500) }
    process.stdout.write(String(error).slice(-800) + '\\n')
  }
}

const versions = JSON.parse(await readFile(join(root, 'node_modules', '.package-lock.json'), 'utf8').catch(() => 'null'))
const report = {
  measuredAt: new Date().toISOString(),
  node: process.version,
  chrome,
  note: 'Per-file gzip summed, same method as nuxt/ui test/bundle/size.mjs. Transitions disabled. Two warmup iterations dropped. This machine is not the v0 reference bench host.',
  built,
  runtime,
  lockPresent: versions !== null,
}
await writeFile(join(root, 'results.json'), JSON.stringify(report, null, 2))
process.stdout.write('wrote results.json\\n')
