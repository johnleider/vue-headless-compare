/**
 * SSR renderToString and an APG keyboard pass for the overlap controls.
 *
 * Same component trees as measure-wide.mjs. Select and Combobox labels are
 * Apple, Banana, and Cherry so typeahead has distinct first letters. This is
 * not a timing benchmark and it does not write results-wide.json.
 *
 * Packages are the pins in package.json. That is published @vuetify/v0, not
 * a dev branch.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { cpus, hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createServer } from 'vite'
import { chromium } from 'playwright'
import { indexHtml, mainTs, plainScript, sourceFor, viteConfig } from './fixtures.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const chrome = process.env.CHROME || chromium.executablePath()
const fixturesDir = join(root, 'fixtures-audit')
const only = new Set((process.env.ONLY ?? '').split(',').filter(Boolean))

const auditItems = `const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = [
  { id: 'apple', label: 'Apple' },
  { id: 'banana', label: 'Banana' },
  { id: 'cherry', label: 'Cherry' },
]`

const rows = [
  ['v0', 'button'],
  ['sdk', 'button'],
  ['v0', 'checkbox'],
  ['reka', 'checkbox'],
  ['sdk', 'checkbox'],
  ['v0', 'slider'],
  ['reka', 'slider'],
  ['sdk', 'slider'],
  ['v0', 'tabs'],
  ['reka', 'tabs'],
  ['sdk', 'tabs'],
  ['v0', 'dialog'],
  ['reka', 'dialog'],
  ['sdk', 'dialog'],
  ['v0', 'select'],
  ['reka', 'select'],
  ['sdk', 'select'],
  ['v0', 'combobox'],
  ['reka', 'combobox'],
  ['sdk', 'combobox'],
]

function sniff (html) {
  return {
    bytes: Buffer.byteLength(html),
    gzip: gzipSync(html).length,
    hasPanel: html.includes('data-bench="panel"'),
    hasDialog: html.includes('role="dialog"'),
    hasOption: html.includes('role="option"'),
    hasTab: html.includes('role="tab"'),
    hasApple: html.includes('Apple'),
  }
}

function check (name, pass, detail) {
  return { name, pass: Boolean(pass), detail }
}

async function frames (page, count = 2) {
  for (let index = 0; index < count; index++) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(null))))
  }
}

async function optionState (page) {
  return page.evaluate(() => {
    function visible (element) {
      return element instanceof HTMLElement && element.getClientRects().length > 0
    }
    const options = [...document.querySelectorAll('[role="option"]')].filter(visible)
    const activeId = document.activeElement?.getAttribute('aria-activedescendant')
      || document.querySelector('[aria-activedescendant]')?.getAttribute('aria-activedescendant')
    const active = activeId ? document.getElementById(activeId) : null
    const focused = document.activeElement?.getAttribute('role') === 'option' ? document.activeElement : null
    const selected = options.find(element => element.getAttribute('aria-selected') === 'true')
    const current = (active && visible(active) ? active : null) || focused || selected || (options.length === 1 ? options[0] : null)
    return {
      text: current?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      count: options.length,
      texts: options.map(element => element.textContent?.replace(/\s+/g, ' ').trim() ?? ''),
      expanded: document.querySelector('[aria-expanded]')?.getAttribute('aria-expanded') ?? null,
    }
  })
}

function seesBanana (state) {
  if (/banana/i.test(state.text)) return true
  return state.texts.length > 0 && state.texts.every(text => /banana/i.test(text))
}

async function until (page, read, ready, ms = 700) {
  const deadline = Date.now() + ms
  let state = await read()
  while (Date.now() < deadline && !ready(state)) {
    await frames(page, 1)
    state = await read()
  }
  return state
}

async function renderClosed (server) {
  const mod = await server.ssrLoadModule('/src/App.vue')
  const html = await renderToString(createSSRApp({
    setup () {
      return () => h(mod.default, { show: true, count: 3, copies: 1 })
    },
  }))
  return { ok: true, ...sniff(html) }
}

async function mount (page) {
  await page.waitForFunction(() => typeof window.__bench === 'function')
  await page.evaluate(() => window.__bench(null))
  await frames(page)
}

async function auditButton (page) {
  const button = page.locator('[data-bench="root"] button, [data-bench="root"] [role="button"]').first()
  const found = await button.count()
  if (!found) return [check('button exists', false, 'no button')]
  const detail = await button.evaluate(element => ({
    tag: element.tagName.toLowerCase(),
    role: element.getAttribute('role'),
    name: element.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  }))
  const native = detail.tag === 'button' && !detail.role
  return [
    check('name is Button', detail.name === 'Button', detail),
    check('button role', native || detail.role === 'button', detail),
  ]
}

async function auditCheckbox (page) {
  const box = page.locator('[role="checkbox"]').first()
  if (!await box.count()) return [check('role=checkbox', false, 'missing')]
  const start = await box.getAttribute('aria-checked')
  await box.focus()
  await page.keyboard.press('Space')
  const after = await until(page, () => box.getAttribute('aria-checked'), value => value === 'true')
  return [
    check('role=checkbox', true, { start }),
    check('unchecked at rest', start !== 'true', { start }),
    check('Space checks', after === 'true', { start, after }),
  ]
}

async function auditSlider (page) {
  const thumb = page.locator('[role="slider"]').first()
  if (!await thumb.count()) return [check('role=slider', false, 'missing')]
  async function read () {
    return thumb.evaluate(element => {
      const input = element instanceof HTMLInputElement ? element : null
      return {
        now: element.getAttribute('aria-valuenow') ?? input?.value ?? null,
        min: element.getAttribute('aria-valuemin') ?? (input ? input.min : null),
        max: element.getAttribute('aria-valuemax') ?? (input ? input.max : null),
        tag: element.tagName.toLowerCase(),
      }
    })
  }
  const start = await read()
  await thumb.focus()
  await page.keyboard.press('ArrowRight')
  const raised = await until(page, read, value => Number(value.now) > Number(start.now))
  await page.keyboard.press('ArrowLeft')
  const lowered = await until(page, read, value => Number(value.now) < Number(raised.now))
  return [
    check('role=slider', true, start),
    check('value bounds', start.min !== null && start.max !== null && start.now !== null, start),
    check('ArrowRight raises', Number(raised.now) > Number(start.now), { start: start.now, raised: raised.now }),
    check('ArrowLeft lowers', Number(lowered.now) < Number(raised.now), { raised: raised.now, lowered: lowered.now }),
  ]
}

async function auditTabs (page) {
  const tabs = page.locator('[role="tab"]')
  const count = await tabs.count()
  if (!count) return [check('role=tab', false, 'missing')]
  async function read () {
    return page.evaluate(() => {
      const nodes = [...document.querySelectorAll('[role="tab"]')]
      const selected = nodes.find(element => element.getAttribute('aria-selected') === 'true')
      const panel = [...document.querySelectorAll('[role="tabpanel"]')].find(element => {
        return element instanceof HTMLElement && element.getClientRects().length > 0 && element.textContent?.trim()
      })
      return {
        list: document.querySelector('[role="tablist"]') !== null,
        count: nodes.length,
        selected: selected?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        focused: document.activeElement?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
        panel: panel?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
      }
    })
  }
  await tabs.first().focus()
  const rest = await read()
  await page.keyboard.press('ArrowRight')
  const right = await until(page, read, value => /two/i.test(value.selected) || /two/i.test(value.focused) || /two/i.test(value.panel))
  await page.keyboard.press('End')
  const end = await until(page, read, value => /three/i.test(value.selected) || /three/i.test(value.focused) || /three/i.test(value.panel))
  await page.keyboard.press('Home')
  const home = await until(page, read, value => /one/i.test(value.selected) || /one/i.test(value.focused) || /panel one/i.test(value.panel))
  const onTwo = value => /two/i.test(value.selected) || /two/i.test(value.focused) || /two/i.test(value.panel)
  return [
    check('tablist', rest.list, rest),
    check('three tabs', rest.count === 3, rest),
    check('one selected at rest', /one/i.test(rest.selected), rest),
    check('ArrowRight moves', onTwo(right), right),
    check('End moves to last', /three/i.test(end.selected) || /three/i.test(end.focused) || /three/i.test(end.panel), end),
    check('Home moves to first', /one/i.test(home.selected) || /one/i.test(home.focused) || /panel one/i.test(home.panel), home),
  ]
}

async function visibleDialog (page) {
  return page.evaluate(() => {
    return [...document.querySelectorAll('[role="dialog"]')].some(element => {
      return element instanceof HTMLElement && element.getClientRects().length > 0
    })
  })
}

async function auditDialog (page) {
  const before = await visibleDialog(page)
  const trigger = page.getByRole('button', { name: 'Open' }).first()
  await trigger.click({ timeout: 1500 })
  await page.waitForFunction(() => {
    return [...document.querySelectorAll('[role="dialog"]')].some(element => {
      return element instanceof HTMLElement && element.getClientRects().length > 0
    })
  }, { timeout: 1500 }).catch(() => {})
  const opened = await visibleDialog(page)
  const inside = await page.evaluate(() => {
    const dialog = [...document.querySelectorAll('[role="dialog"]')].find(element => {
      return element instanceof HTMLElement && element.getClientRects().length > 0
    })
    return Boolean(dialog && dialog.contains(document.activeElement))
  })
  await page.keyboard.press('Escape')
  const closed = await until(page, () => visibleDialog(page), value => value === false)
  const back = await until(page, async () => {
    return trigger.evaluate(element => element === document.activeElement || element.contains(document.activeElement))
  }, value => value === true)
  return [
    check('closed at rest', before === false, { before }),
    check('opens a dialog', opened === true, { opened }),
    check('focus enters', inside, { inside }),
    check('Escape closes', closed === false, { closed }),
    check('focus returns', back === true, { back }),
  ]
}

async function openList (page) {
  const trigger = page.locator('[data-bench="root"]').locator('[role="combobox"], button').first()
  await trigger.click({ timeout: 1500 })
  return until(page, () => optionState(page), state => state.count >= 3, 1200)
}

async function auditSelect (page) {
  const opened = await openList(page)
  const before = await optionState(page)
  await page.keyboard.press('ArrowDown')
  const moved = await until(page, () => optionState(page), state => state.text !== '' && state.text !== before.text)
  await page.keyboard.press('b')
  const typed = await until(page, () => optionState(page), seesBanana)
  await page.keyboard.press('Escape')
  const closed = await until(page, () => optionState(page), state => state.count === 0 || state.expanded === 'false')
  const back = await page.evaluate(() => {
    const trigger = document.querySelector('[role="combobox"]') || document.querySelector('[data-bench="root"] button')
    return Boolean(trigger && (trigger === document.activeElement || trigger.contains(document.activeElement)))
  })
  return [
    check('opens options', opened.count >= 3, opened),
    check('ArrowDown highlights', moved.text !== '' && moved.text !== before.text, { before: before.text, after: moved.text }),
    check('typeahead Banana', seesBanana(typed), typed),
    check('Escape closes', closed.count === 0 || closed.expanded === 'false', closed),
    check('focus returns', back, { back }),
  ]
}

async function auditCombobox (page) {
  const input = page.locator('[role="combobox"]').first()
  if (!await input.count()) return [check('role=combobox', false, 'missing')]
  await input.click({ timeout: 1500 })
  await input.pressSequentially('Ban', { delay: 20 })
  let filtered = await until(page, () => optionState(page), seesBanana, 1200)
  if (!seesBanana(filtered)) {
    await page.keyboard.press('ArrowDown')
    filtered = await until(page, () => optionState(page), seesBanana, 1200)
  }
  await page.keyboard.press('Escape')
  const closed = await until(page, () => optionState(page), state => state.count === 0 || state.expanded === 'false')
  const back = await input.evaluate(element => element === document.activeElement)
  return [
    check('role=combobox', true, {}),
    check('typing finds Banana', seesBanana(filtered), filtered),
    check('Escape closes', closed.count === 0 || closed.expanded === 'false', closed),
    check('focus stays on input', back, { back }),
  ]
}

const auditors = {
  button: auditButton,
  checkbox: auditCheckbox,
  slider: auditSlider,
  tabs: auditTabs,
  dialog: auditDialog,
  select: auditSelect,
  combobox: auditCombobox,
}

async function writeFixture (name, source) {
  const dir = join(fixturesDir, name)
  await mkdir(join(dir, 'src'), { recursive: true })
  await writeFile(join(dir, 'index.html'), indexHtml)
  await writeFile(join(dir, 'vite.config.ts'), viteConfig)
  await writeFile(join(dir, 'src', 'App.vue'), source)
  await writeFile(join(dir, 'src', 'main.ts'), mainTs)
  return dir
}

async function versionOf (name) {
  const file = join(root, 'node_modules', name, 'package.json')
  return JSON.parse(await readFile(file, 'utf8')).version
}

const browser = await chromium.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
})

const reportRows = []
try {
  for (const [lib, kind] of rows) {
    const name = lib + '-' + kind
    if (only.size && !only.has(name)) continue
    process.stdout.write('audit ' + name + '\n')
    const setup = kind === 'select' || kind === 'combobox' ? auditItems : plainScript
    const dir = await writeFixture(name, sourceFor(lib, kind, setup))
    const server = await createServer({
      root: dir,
      server: {
        host: '127.0.0.1',
        port: 0,
        fs: { allow: [root, dir] },
      },
      appType: 'spa',
      ssr: {
        external: ['vue', '@vuetify/v0', 'reka-ui', '@ui-sdk/vue', '@ui-sdk/core'],
      },
    })
    const row = { name, lib, kind, ssr: null, checks: [], roles: [], errors: [] }
    try {
      await server.listen()
      const address = server.httpServer?.address()
      const port = address && typeof address === 'object' ? address.port : 0
      try {
        row.ssr = await renderClosed(server)
      } catch (error) {
        row.ssr = {
          ok: false,
          error: error instanceof Error ? (error.stack ?? error.message).slice(0, 1500) : String(error).slice(0, 1500),
        }
      }
      const page = await browser.newPage()
      page.on('pageerror', error => row.errors.push(String(error).slice(0, 300)))
      try {
        await page.goto('http://127.0.0.1:' + port + '/?count=3&copies=1', { waitUntil: 'networkidle' })
        await mount(page)
        row.roles = await page.evaluate(() => {
          return [...new Set([...document.querySelectorAll('[role]')].map(element => element.getAttribute('role')))]
        })
        row.checks = await auditors[kind](page)
      } catch (error) {
        row.errors.push(String(error).slice(0, 800))
      } finally {
        await page.close()
      }
    } finally {
      await server.close()
    }
    const failed = row.checks.filter(item => !item.pass).map(item => item.name)
    process.stdout.write('  ssr ' + (row.ssr?.ok ? 'ok' : 'fail') + '  fail ' + (failed.join(', ') || 'none') + '\n')
    reportRows.push(row)
  }
} finally {
  await browser.close()
}

const day = new Date().toISOString().slice(0, 10)
const report = {
  measuredAt: new Date().toISOString(),
  node: process.version,
  host: hostname(),
  cpu: cpus()[0]?.model ?? '',
  logicalCpus: cpus().length,
  chrome,
  versions: {
    vue: await versionOf('vue'),
    v0: await versionOf('@vuetify/v0'),
    reka: await versionOf('reka-ui'),
    sdk: await versionOf('@ui-sdk/vue'),
    core: await versionOf('@ui-sdk/core'),
  },
  note: 'renderToString of a closed control, then one Chromium pass. Not a timer. Select and Combobox use Apple, Banana, Cherry. Pins from package.json, not a git branch. A failed check is a recorded outcome. Dialog opens with a trusted click. Other keys go through Playwright.',
  rows: reportRows,
}
const out = join(root, 'results', day + '-audit.json')
await mkdir(join(root, 'results'), { recursive: true })
await writeFile(out, JSON.stringify(report, null, 2))
process.stdout.write('wrote ' + out + '\n')
