/**
 * Shared overlap fixtures. measure-wide.mjs and audit.mjs both render these
 * trees. Do not change a template here without meaning to change the published
 * size comparison.
 */
export const indexHtml = `<!doctype html>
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

export const viteConfig = `import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: { sourcemap: false, cssCodeSplit: false, minify: 'esbuild' },
})
`

export const mainTs = `import { createApp, h, nextTick, ref } from 'vue'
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

export function page (script, body) {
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

export const itemsScript = `const props = defineProps<{ show: boolean, count: number, copies: number }>()
const items = Array.from({ length: props.count }, (_, index) => ({
  id: 'item-' + index,
  label: 'Item ' + index,
}))`

export const plainScript = `const props = defineProps<{ show: boolean, count: number, copies: number }>()`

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

export const imports = {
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

export function widget (lib, kind) {
  const bodies = { select: selectBody, dialog: dialogBody, tabs: tabsBody, combobox: comboboxBody, checkbox: checkboxBody, slider: sliderBody, button: buttonBody }
  return bodies[kind][lib]
}

export function allBody (lib) {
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

export const apps = {}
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

export function sourceFor (lib, kind, setup) {
  const header = lib === 'vue' ? '' : imports[lib][kind]
  const body = kind === 'all' ? allBody(lib) : widget(lib, kind)
  return page(header + '\n' + setup, body)
}

