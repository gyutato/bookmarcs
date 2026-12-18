import { expect, mock, test } from 'claude-code/testing'
import type { Engine, MockClock, Mounted } from 'claude-code/testing'
import type {
  ConfigRow,
  EngineInterface,
  On,
  PaneOpenArgs,
  RenderSurface,
  UiScrollArgs,
  UiSelection,
} from 'claude-code'

import {
  PALETTES,
  actOnKey,
  enterOn,
  goesOn,
  jumpTo,
  keysOf,
  localZone,
  partsOf,
  promptOf,
  pressBookmark,
  schemeOf,
} from '../hooks/register'
import type { Bookmark } from '../types'

const PANE = {
  plugin: 'bookmarcs',
  component: 'Pane',
  requestId: 'bookmarcs',
  props: {
    title: '북마크',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const SURFACES = ['terminal', 'desktop'] as const

// The person picking a theme in the `/config` menu.
const pickTheme = ($: Engine, value: string, previous: string) =>
  $.config.set({
    key: 'theme',
    value,
    previous,
    provider: { plugin: 'engine', tier: 'core' },
    origin: { kind: 'composer' },
  })

// The person typing `/<command>` at the fullscreen prompt.
const run = (
  $: Engine,
  command: 'marcs-add' | 'marcs' | 'marcs-ask' | 'marcs-send',
  args = '',
) =>
  $.command.run({
    command,
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

const ROW: UiSelection = { text: '목적: 긴 세션에서 합의를 옆에 띄워 둔다', requestId: 'msg-1' }

// The theme's row of the `/config` menu, holding the theme's name.
const themeRow = (value: string): ConfigRow => ({
  key: 'theme',
  label: 'Theme',
  kind: 'choice',
  value,
  options: ['auto', 'dark', 'light', 'dark-daltonized', 'light-daltonized', 'dark-ansi', 'light-ansi'],
  provider: { plugin: 'engine', tier: 'core' },
  isLocked: false,
})

// 04:12 UTC, which the pane draws as it is while the machine's zone is not
// known, as in a kit that answers no `fs.stat`.
const NOW = Date.UTC(2026, 11, 14, 4, 12)

// The engine beneath the plugin: the person's selection, the panes it holds
// and what each open asked, the toasts it showed, how each write of the
// bookmarks was kept, its clock, the theme `/config` holds (`auto`, as a
// fresh install has it) and the pane's focus ring. A pane it opens anew
// shows, unless a pane holds the keyboard; one behind another plugin's pane
// comes in front only on an open asking `focus`, unless the surface refuses
// the keys to it. A pane that shows takes the keys an open asks for, unless
// text waits in the composer. A terminal too narrow places no pane.
const world = (on: On) => {
  const seen = {
    selection: undefined as UiSelection | undefined,
    panes: [] as string[],
    isShown: false,
    isFocusRefused: false,
    isKeyboardHeld: false,
    hasDraft: false,
    focused: undefined as string | undefined,
    unplaced: undefined as string | undefined,
    opens: [] as (true | undefined)[],
    opened: [] as PaneOpenArgs[],
    toasts: [] as string[],
    commands: [] as { name: string; immediate?: true }[],
    keptAs: [] as (string | undefined)[],
    stored: [] as Bookmark[],
    clock: mock.clock(on, { now: NOW }) as MockClock,
    theme: 'auto',
    ring: undefined as string | undefined,
  }
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('config.list', () => ({ value: [themeRow(seen.theme)] }))
  on('config.set', (_, e) => {
    seen.theme = String(e.value)

    return { value: e.value }
  })
  on('command.register', (_, e) => {
    seen.commands.push({ name: e.name, immediate: e.immediate })

    return { value: { command: e.name } }
  })
  on('ui.selection', () => ({ value: seen.selection }))
  on('ui.panes', () => ({
    value: seen.panes.map(id => ({
      id,
      title: '북마크',
      isShown: seen.isShown,
      isFocused: id === seen.focused,
      isPlaced: true,
    })),
  }))
  on('ui.open', (_, e) => {
    seen.opens.push(e.focus)
    seen.opened.push(e)

    if (seen.unplaced !== undefined) {
      return { value: { isPlaced: false, reason: seen.unplaced } }
    }

    if (!seen.panes.includes(e.id)) {
      seen.panes = [...seen.panes, e.id]
      seen.isShown = !seen.isKeyboardHeld
    } else if (e.focus && !seen.isFocusRefused) {
      seen.isShown = true
    }

    if (e.focus && seen.isShown && !seen.hasDraft) {
      seen.focused = e.id
    }

    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    seen.panes = seen.panes.filter(id => id !== e.id)
    seen.isShown = false

    if (seen.focused === e.id) {
      seen.focused = undefined
    }

    return { value: undefined }
  })
  on('ui.toast', (_, e) => {
    seen.toasts.push(e.text)

    return { value: undefined }
  })
  on('state.set', async (_, e, next) => {
    const set = await next(e)

    if (e.key === 'bookmarks') {
      seen.keptAs.push(e.lasts)
      seen.stored = e.value.value
    }

    if (e.key === 'ring') {
      seen.ring = e.value
    }

    return set
  })
  // The ring moves where the person sends it: the element carries the
  // plugin's name, so the hook names every plugin's.
  on('ui.focus', { plugin: '*' }, () => ({}))

  return seen
}

test('/marcs-add adds a row selection, keeps it with the transcript, opens the pane', async ($, on) => {
  const seen = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  expect(seen.commands).toEqual([
    { name: 'marcs-add', immediate: true },
    { name: 'marcs', immediate: true },
    { name: 'marcs-ask', immediate: true },
    { name: 'marcs-send', immediate: true },
  ])

  seen.selection = ROW
  const ran = await run($, 'marcs-add')

  expect(ran.text).toBeUndefined()
  expect(seen.stored).toEqual([{ id: 1, requestId: 'msg-1', text: ROW.text, addedAt: NOW }])
  expect(seen.keptAs).toEqual(['transcript'])
  expect(seen.panes).toEqual(['bookmarcs'])
  expect(seen.toasts).toEqual(['북마크를 추가했습니다 (1개).'])

  // A second /marcs-add while the pane is open leaves the pane as it is.
  seen.selection = { text: '두 번째', requestId: 'msg-2' }
  await run($, 'marcs-add')
  expect(seen.opens).toEqual([undefined])

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /합의를 옆에/ }))?.text).toBe(ROW.text)
    expect((await ui.find({ type: 'Text', text: /^두 번째$/ }))?.text).toBe('두 번째')
    expect((await ui.find({ type: 'Text', text: /saved$/ }))?.text).toBe('2 saved')
    await ui.unmount()
  }
})

test('/marcs-add refuses a selection that lies in no single row', async ($, on) => {
  const seen = world(on)
  seen.selection = { text: '여러 row에 걸친 텍스트' }
  const ran = await run($, 'marcs-add')

  expect(ran.text).toBeUndefined()
  expect(seen.toasts).toEqual([expect.stringMatching(/한 메시지\(row\) 안의 선택만/)])
  expect(seen.stored).toEqual([])
  expect(seen.keptAs).toEqual([])
  expect(seen.panes).toEqual([])
})

test('/marcs-add says so when nothing is selected', async ($, on) => {
  const seen = world(on)

  for (const selection of [undefined, { text: '  \n', requestId: 'msg-1' }]) {
    seen.selection = selection
    seen.toasts = []
    const ran = await run($, 'marcs-add')

    expect(ran.text).toBeUndefined()
    expect(seen.toasts).toEqual([expect.stringMatching(/선택한 텍스트가 없습니다/)])
  }

  expect(seen.stored).toEqual([])
  expect(seen.panes).toEqual([])
})

test('the pane adds the selection with its button, once', async ($, on) => {
  const seen = world(on)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /북마크가 없습니다/ })).toBeDefined()
    await ui.unmount()
  }

  for (const surface of SURFACES) {
    seen.toasts = []
    seen.selection = { ...ROW, requestId: `msg-${surface}` }
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'add' })
    await ui.press({ key: 'add' })

    const list = seen.stored
    expect(list.filter(one => one.requestId === `msg-${surface}`)).toHaveLength(1)
    expect(seen.toasts).toEqual([
      `북마크를 추가했습니다 (${list.length}개).`,
      '이미 북마크한 텍스트입니다.',
    ])
    expect((await ui.find({ type: 'Text', text: /합의를 옆에/ }))?.text).toBe(ROW.text)
    await ui.unmount()
  }
})

test('the pane refuses a selection outside a row and says why', async ($, on) => {
  const seen = world(on)
  seen.selection = { text: 'pane 안에서 고른 텍스트' }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'add' })

  expect(seen.stored).toEqual([])
  expect(seen.toasts[0]).toMatch(/한 메시지\(row\) 안의 선택만/)
  await ui.unmount()
})

test('pressing a bookmark scrolls the transcript to its row', async ($, on) => {
  const seen = world(on)
  seen.selection = ROW
  await run($, 'marcs-add')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  // The kit holds no transcript, so nothing beneath answers a scroll to a
  // row: the press reaching `$.ui.scroll` is what shows here.
  await expect(ui.press({ key: 'jump:1' })).rejects.toThrow('ui.scroll')
  await ui.unmount()

  // What the press asks of `$.ui.scroll`, and what a refusal shows.
  for (const answer of [{}, { deny: 'not person-initiated' }]) {
    const scrolls: UiScrollArgs[] = []
    const toasts: string[] = []
    const fake = {
      ui: {
        scroll: async (args: UiScrollArgs) => (scrolls.push(args), answer),
        toast: (text: string) => toasts.push(text),
      },
    }
    await jumpTo(fake as unknown as EngineInterface, { id: 1, requestId: 'msg-1', text: ROW.text })

    expect(scrolls).toEqual([{ to: { requestId: 'msg-1' }, block: 'start' }])
    expect(toasts).toEqual(
      'deny' in answer ? ['원래 위치로 이동하지 못했습니다: not person-initiated'] : [],
    )
  }
})

test('a bookmark is deleted with its button, the rest kept', async ($, on) => {
  const seen = world(on)

  for (const surface of SURFACES) {
    for (const requestId of ['a', 'b']) {
      seen.selection = { text: `${surface} ${requestId}`, requestId }
      await run($, 'marcs-add')
    }

    const [first, second] = seen.stored
    const ui = await $.ui.mount({ ...PANE, surface })
    seen.keptAs = []
    await ui.press({ key: `delete:${first?.id}` })

    expect(seen.stored).toEqual([second])
    expect(seen.keptAs).toEqual(['transcript'])
    expect(await ui.find({ key: `jump:${first?.id}` })).toBeUndefined()
    expect(await ui.find({ key: `jump:${second?.id}` })).toBeDefined()

    await ui.press({ key: `delete:${second?.id}` })
    expect(seen.stored).toEqual([])
    await ui.unmount()
  }
})

test('/marcs opens the pane and folds it again', async ($, on) => {
  const seen = world(on)

  expect(await run($, 'marcs')).toMatchObject({ text: undefined })
  expect(seen.panes).toEqual(['bookmarcs'])

  await run($, 'marcs')
  expect(seen.panes).toEqual([])

  await run($, 'marcs')
  expect(seen.panes).toEqual(['bookmarcs'])
})

test("a pane behind another plugin's comes in front, and folds once it shows", async ($, on) => {
  const seen = world(on)
  seen.panes = ['bookmarcs']

  seen.selection = ROW
  expect(await run($, 'marcs-add')).toMatchObject({ text: undefined })
  expect(seen.stored).toHaveLength(1)
  expect(seen.isShown).toBe(true)
  expect(seen.opens).toEqual([undefined, true])

  // Another plugin's pane comes in front again: /marcs shows ours.
  seen.isShown = false
  seen.opens = []
  expect(await run($, 'marcs')).toMatchObject({ text: undefined })
  expect(seen.panes).toEqual(['bookmarcs'])
  expect(seen.isShown).toBe(true)
  expect(seen.opens).toEqual([undefined, true])

  await run($, 'marcs')
  expect(seen.panes).toEqual([])
})

test("a pane kept behind another plugin's says how to show it", async ($, on) => {
  const seen = world(on)
  seen.panes = ['bookmarcs']
  seen.isFocusRefused = true

  const behind = expect.stringMatching(/다른 pane 뒤에 열려 있습니다/)
  expect((await run($, 'marcs')).text).toBeUndefined()
  expect(seen.toasts).toEqual([behind])
  expect(seen.panes).toEqual(['bookmarcs'])

  seen.selection = ROW
  seen.toasts = []
  expect((await run($, 'marcs-add')).text).toBeUndefined()
  expect(seen.toasts).toEqual(['북마크를 추가했습니다 (1개).', behind])
  expect(seen.stored).toHaveLength(1)
})

test('a pane the terminal places nowhere says why', async ($, on) => {
  const seen = world(on)
  seen.unplaced = 'terminal is 90 columns wide'

  for (const command of ['marcs', 'marcs-add'] as const) {
    seen.selection = ROW
    seen.toasts = []
    expect((await run($, command)).text).toBeUndefined()
    expect(seen.toasts.at(-1)).toBe('북마크 pane을 열지 못했습니다: terminal is 90 columns wide')
  }
})

test('a selection past what a transcript keeps is refused, the rest kept', async ($, on) => {
  const seen = world(on)
  seen.selection = ROW
  await run($, 'marcs-add')

  seen.selection = { text: 'x'.repeat(100_000), requestId: 'msg-2' }
  seen.toasts = []
  const ran = await run($, 'marcs-add')

  expect(ran.text).toBeUndefined()
  expect(seen.toasts).toEqual([expect.stringMatching(/약 100,000자까지 저장됩니다/)])
  expect(seen.stored).toEqual([{ id: 1, requestId: 'msg-1', text: ROW.text, addedAt: NOW }])
})


const FOCUSED = { ...PANE, props: { ...PANE.props, isFocused: true } } as const

// The person's Tab or click moving the pane's focus ring onto an element.
const ringOn = ($: Engine, element: string) =>
  $.ui.focus({
    component: 'Pane',
    requestId: 'bookmarcs',
    plugin: 'bookmarcs',
    element,
    origin: { kind: 'person' },
  })

// The cursor's row: the one number drawn as a badge.
const cursorOn = async <P extends RenderSurface>(ui: Mounted<P, 'Pane'>) =>
  (await ui.findAll({ type: 'Text', text: /^\d{2,}$/ })).find(
    one => one.props.backgroundColor !== undefined,
  )?.text

// What the keys row offers, in order.
const hintsOn = async <P extends RenderSurface>(ui: Mounted<P, 'Pane'>) =>
  (await ui.findAll({ type: 'Text', text: /^▐.+▌ \S+$/ })).map(one => one.text)

// One /marcs-add for each text, each selected in a row of its own.
const addAll = async ($: Engine, seen: ReturnType<typeof world>, texts: readonly string[]) => {
  for (const [index, text] of texts.entries()) {
    seen.selection = { text, requestId: `msg-${index + 1}` }
    await run($, 'marcs-add')
  }
}

const THREE: Bookmark[] = ['하나', '둘', '셋'].map((text, index) => ({
  id: index + 1,
  requestId: `msg-${index + 1}`,
  text,
}))

// A `$` of the plugin's own for a key pressed in the pane, which the kit
// cannot raise: the plugin's values in memory, how each write of the
// bookmarks was kept, where it sent the focus ring and scrolled the pane,
// the person's selection and the toasts shown. The ring is kept as the
// terminal keeps it: at a place in the order of what the pane draws (the
// add Button, then each row's text, expand mark and delete mark), a move
// read against what is drawn, which changes only when the pane draws
// again (`draw`), the ring staying at its place. It starts on the
// cursor's row, as the pane taking the keys puts it.
const own = (list: readonly Bookmark[], cursor?: number, selection?: UiSelection) => {
  const kept: Record<string, unknown> = {
    bookmarks: { shape: 'bookmarks-1', value: list },
    cursor,
  }
  const stopsOf = () => [
    'add',
    ...(kept.bookmarks as { value: Bookmark[] }).value.flatMap(one => [
      `jump:${one.id}`,
      ...(partsOf(one.text).some(part => 'table' in part) ? [`view:${one.id}`] : []),
      `delete:${one.id}`,
    ]),
  ]
  let stops = stopsOf()
  let at = stops.indexOf(`jump:${(list.find(one => one.id === cursor) ?? list[0])?.id}`)
  const keptAs: (string | undefined)[] = []
  const focused: string[] = []
  const scrolled: UiScrollArgs[] = []
  const toasts: string[] = []
  let version = 0
  const fake = {
    state: {
      get: async (ref: { key: string }) => ({ value: kept[ref.key], version }),
      set: async (ref: { key: string }, value: unknown, options?: { lasts?: string }) => {
        kept[ref.key] = value
        version += 1

        if (ref.key === 'bookmarks') {
          keptAs.push(options?.lasts)
        }

        return { isSet: true, version }
      },
    },
    ui: {
      focus: async (args: { key: string }) => {
        focused.push(args.key)
        at = stops.indexOf(args.key)

        return {}
      },
      scroll: async (args: UiScrollArgs) => {
        scrolled.push(args)

        return {}
      },
      selection: async () => selection,
      toast: (text: string) => toasts.push(text),
    },
    clock: { now: async () => NOW },
  }

  return {
    $: fake as unknown as EngineInterface,
    keptAs,
    focused,
    scrolled,
    toasts,
    texts: () => (kept.bookmarks as { value: Bookmark[] }).value.map(one => one.text),
    cursor: () => kept.cursor,
    ring: () => kept.ring,
    draw: () => {
      stops = stopsOf()
    },
    // What the ring is on, as drawn.
    ringOn: () => stops[at],
  }
}

test('a bookmark row shows its number, when it was added and a delete mark', async ($, on) => {
  const seen = world(on)
  seen.selection = ROW
  await run($, 'marcs-add')
  await seen.clock.set(Date.UTC(2026, 11, 14, 5, 30))
  seen.selection = { text: '두 번째', requestId: 'msg-2' }
  await run($, 'marcs-add')

  expect(seen.stored.map(one => one.addedAt)).toEqual([NOW, Date.UTC(2026, 11, 14, 5, 30)])

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const texts = (await ui.findAll({ type: 'Text' })).map(one => one.text)

    expect(texts).toEqual(
      expect.arrayContaining([' MARCS ', '2 saved', '01', '04:12', '02', '05:30']),
    )
    expect(await ui.find({ type: 'Button', key: 'delete:1', text: '✕' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'delete:2', text: '✕' })).toBeDefined()
    expect((await ui.find({ key: 'add' }))?.props).toMatchObject({ hotkey: 'a' })
    // The first is the cursor until the person moves it: its number is a
    // badge, its row banded, and the ring starts on it when the pane takes
    // the keys, so Enter jumps to it.
    expect(await cursorOn(ui)).toBe('01')
    expect((await ui.find({ key: 'item:1' }))?.props.backgroundColor).toBeDefined()
    expect((await ui.find({ key: 'item:2' }))?.props.backgroundColor).toBeUndefined()
    expect((await ui.find({ key: 'jump:1' }))?.props.autoFocus).toBe(true)
    expect((await ui.find({ key: 'jump:2' }))?.props.autoFocus).toBeUndefined()
    await ui.unmount()
  }
})

test('a bookmark an earlier version kept, with no time, still draws', async ($, on) => {
  world(on)
  // What the version before `addedAt` wrote, under the same shape tag.
  const earlier = [{ id: 1, requestId: 'msg-1', text: '예전 북마크' }]
  on('state.get', (_, e, next) =>
    e.key === 'bookmarks'
      ? { value: { value: { shape: 'bookmarks-1', value: earlier }, version: 1 } }
      : next(e),
  )

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect((await ui.find({ type: 'Text', text: /예전/ }))?.text).toBe('예전 북마크')
    expect(await ui.find({ type: 'Text', text: '--:--' })).toBeDefined()
    expect(await cursorOn(ui)).toBe('01')
    await ui.unmount()
  }
})

test('j and k move the cursor and the focus ring with it, stopping at either end', async () => {
  const pane = own(THREE)

  await actOnKey(pane.$, 'j')
  expect(pane.cursor()).toBe(2)
  expect(pane.focused).toEqual(['jump:2'])
  // The plugin's own move raises no hook of its own: where the ring went
  // is kept for Enter as it goes.
  expect(pane.ring()).toBe('jump:2')

  await actOnKey(pane.$, 'j')
  await actOnKey(pane.$, 'j')
  expect(pane.cursor()).toBe(3)
  await actOnKey(pane.$, 'k')
  expect(pane.cursor()).toBe(2)
  expect(pane.focused).toEqual(['jump:2', 'jump:3', 'jump:3', 'jump:2'])
  // The pane scrolls as little as shows the cursor's row, which the ring
  // moving does not promise.
  expect(pane.scrolled).toEqual(
    ['item:2', 'item:3', 'item:3', 'item:2'].map(key => ({
      to: { key },
      in: 'bookmarcs',
      block: 'nearest',
    })),
  )

  // A cursor whose bookmark is gone stands on the first.
  const stale = own(THREE, 9)
  await actOnKey(stale.$, 'j')
  expect(stale.cursor()).toBe(2)
})

test("d deletes the cursor's bookmark, the cursor and the ring both taking the next", async () => {
  const pane = own(THREE, 2)

  // The pane draws the list without it once the key is answered.
  await actOnKey(pane.$, 'd')
  pane.draw()
  expect(pane.texts()).toEqual(['하나', '셋'])
  expect(pane.cursor()).toBe(3)
  expect(pane.ringOn()).toBe('jump:3')
  // The plugin's own move raises no hook of its own: where the ring went
  // is kept for Enter.
  expect(pane.ring()).toBe('jump:3')

  // After the last row there is none: the cursor and the ring go to the one
  // above.
  await actOnKey(pane.$, 'd')
  pane.draw()
  expect(pane.texts()).toEqual(['하나'])
  expect(pane.cursor()).toBe(1)
  expect(pane.ringOn()).toBe('jump:1')

  await actOnKey(pane.$, 'd')
  expect(pane.texts()).toEqual([])
  expect(pane.keptAs).toEqual(['transcript', 'transcript', 'transcript'])

  // With nothing left, the keys do nothing.
  await actOnKey(pane.$, 'j')
  await actOnKey(pane.$, 'd')
  expect(pane.keptAs).toHaveLength(3)
})

test('d leaves the ring on the cursor from any mark of its row, or off it', async () => {
  const list = ['하나', AROUND, '셋'].map((text, index) => ({
    id: index + 1,
    requestId: `msg-${index + 1}`,
    text,
  }))

  // The table's row draws an expand mark the next row lacks; the add
  // Button stands before every row.
  for (const mark of ['view:2', 'delete:2', 'add']) {
    const pane = own(list, 2)
    await pane.$.ui.focus({ requestId: 'bookmarcs', key: mark })

    await actOnKey(pane.$, 'd')
    pane.draw()
    expect(pane.texts()).toEqual(['하나', '셋'])
    expect(pane.cursor()).toBe(3)
    expect(pane.ringOn()).toBe('jump:3')
  }
})

test('the cursor is drawn where the focus ring or a press last landed', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나', '둘', '셋'])
  const ui = await $.ui.mount({ ...FOCUSED, surface: 'terminal' })

  // Tab onto a row's delete mark, then onto the add Button. Where the ring
  // lands is kept for Enter.
  await ringOn($, 'delete:3')
  expect(await cursorOn(ui)).toBe('03')
  expect(seen.ring).toBe('delete:3')
  expect((await ui.find({ key: 'jump:3' }))?.props.autoFocus).toBe(true)
  await ringOn($, 'add')
  expect(await cursorOn(ui)).toBe('03')
  expect(seen.ring).toBe('add')
  await ringOn($, 'jump:2')
  expect(await cursorOn(ui)).toBe('02')

  await ui.unmount()
})

// What a `$` of `own` is asked, in order: each transcript scroll and each
// write of a value.
const askedOf = (pane: ReturnType<typeof own>) => {
  const asked: string[] = []
  const { scroll } = pane.$.ui
  const { set } = pane.$.state
  pane.$.ui.scroll = async args => (asked.push('scroll'), scroll(args))
  pane.$.state.set = (async (...args: Parameters<typeof set>) => (
    asked.push(`set ${args[0].key}`),
    set(...args)
  )) as typeof set

  return asked
}

test('Enter on a bookmark row jumps to the cursor, even from its delete or expand mark', async () => {
  for (const ring of ['jump:2', 'delete:2', 'view:2']) {
    const pane = own(THREE, 2)
    const asked = askedOf(pane)

    // Told from what the pane shows: the transcript's scroll is asked
    // before anything is awaited, which takes the key.
    const taken = enterOn(pane.$, { list: THREE, cursor: 2, ring, isAsking: false })
    expect(asked).toEqual(['scroll'])
    expect(await taken).toBe(true)

    // The cursor is the bookmark already; nothing deleted.
    expect(asked).toEqual(['scroll'])
    expect(pane.scrolled).toEqual([{ to: { requestId: 'msg-2' }, block: 'start' }])
    expect(pane.texts()).toEqual(['하나', '둘', '셋'])
  }

  // On the add Button, the pane's close mark or nothing yet, the engine
  // presses what the ring is on: the add Button adds.
  for (const ring of ['add', '']) {
    const pane = own(THREE, 2)

    expect(await enterOn(pane.$, { list: THREE, cursor: 2, ring, isAsking: false })).toBe(false)
    expect(pane.scrolled).toEqual([])
  }

  // With no bookmark, there is nothing to jump to.
  expect(await enterOn(own([]).$, { list: [], cursor: 0, ring: 'jump:1', isAsking: false })).toBe(false)
})

test('a press on a bookmark scrolls the transcript first, then makes it the cursor', async () => {
  // The kit has no transcript to scroll: what the press asks, in order.
  const pane = own(THREE, 3)
  const asked = askedOf(pane)

  await pressBookmark(pane.$, THREE[0] as Bookmark)
  expect(asked).toEqual(['scroll', 'set cursor'])
  expect(pane.scrolled).toEqual([{ to: { requestId: 'msg-1' }, block: 'start' }])
  expect(pane.cursor()).toBe(1)
})

test('deleting another row with its button leaves the cursor where it was', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나', '둘', '셋'])
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })

  await ui.press({ key: 'delete:2' })
  expect(seen.stored.map(one => one.text)).toEqual(['하나', '셋'])
  expect(await cursorOn(ui)).toBe('01')
  await ui.unmount()
})

test('the rules and the keys row fit the pane, docked or inline', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나'])
  const cases = [
    {
      props: { ...PANE.props, isFocused: true, bodyColumns: 96, placement: 'inline' },
      hints: ['▐↵▌ jump', '▐a▌ add', '▐d▌ del', '▐j/k▌ move', '▐esc▌ back'],
    },
    {
      props: { ...PANE.props, isFocused: true },
      hints: ['▐↵▌ jump', '▐a▌ add', '▐d▌ del', '▐j/k▌ move'],
    },
    {
      props: { ...PANE.props, bodyColumns: 48 },
      hints: ['▐ctrl+x tab▌ focus', '▐↵▌ jump', '▐j/k▌ move'],
    },
    {
      props: { ...PANE.props, bodyColumns: 24 },
      hints: ['▐ctrl+x tab▌ focus'],
    },
  ] as const

  for (const surface of SURFACES) {
    for (const { props, hints } of cases) {
      const ui = await $.ui.mount({ ...PANE, props, surface })
      const rules = await ui.findAll({ type: 'Text', text: /^─+$/ })

      // A column at the left stays clear for the bar the terminal draws.
      expect(rules.map(one => one.text.length)).toEqual([
        props.bodyColumns - 1,
        props.bodyColumns - 1,
      ])
      expect(await hintsOn(ui)).toEqual(hints)
      await ui.unmount()
    }
  }
})

// The header's count and the add Button's label, as drawn.
const headOn = async <P extends RenderSurface>(ui: Mounted<P, 'Pane'>) => ({
  saved: (await ui.findAll({ type: 'Text', text: /^\d+( saved)?$/ }))[0]?.text,
  add: (await ui.find({ key: 'add' }))?.text,
})

test('the header keeps to one row, shortening the add Button, then the count', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나'])
  // 23 columns is the dock's own width beside a 200-column terminal.
  const cases = [
    { count: 1, bodyColumns: 40, head: { saved: '1 saved', add: '+ add' } },
    { count: 1, bodyColumns: 23, head: { saved: '1 saved', add: '+' } },
    { count: 10, bodyColumns: 40, head: { saved: '10 saved', add: '+ add' } },
    { count: 10, bodyColumns: 23, head: { saved: '10', add: '+' } },
  ] as const

  for (const { count, bodyColumns, head } of cases) {
    if (seen.stored.length < count) {
      const more = count - seen.stored.length
      await addAll($, seen, Array.from({ length: more }, (_, index) => `북마크 ${index + 1}`))
    }

    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns }, surface })

      expect(await headOn(ui)).toEqual(head)
      // Shortened, it is the same Button: primary, `a`, adding.
      expect((await ui.find({ key: 'add' }))?.props).toMatchObject({
        variant: 'primary',
        hotkey: 'a',
      })
      await ui.unmount()
    }
  }

  seen.toasts = []
  seen.selection = { text: '또 하나', requestId: 'msg-new' }
  const narrow = await $.ui.mount({ ...PANE, props: { ...PANE.props, bodyColumns: 23 }, surface: 'terminal' })
  await narrow.press({ key: 'add' })
  expect(seen.toasts).toEqual(['북마크를 추가했습니다 (11개).'])
  await narrow.unmount()
})

test('an empty pane says how to add one, and offers only the keys that apply', async ($, on) => {
  world(on)

  for (const isFocused of [false, true]) {
    const props = { ...PANE.props, isFocused }
    const ui = await $.ui.mount({ ...PANE, props, surface: 'terminal' })

    expect(await ui.find({ type: 'Text', text: /북마크가 없습니다/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /드래그합니다/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '0 saved' })).toBeDefined()
    expect(await hintsOn(ui)).toEqual(
      isFocused ? ['▐a▌ add', '▐esc▌ back'] : ['▐ctrl+x tab▌ focus', '▐a▌ add'],
    )
    await ui.unmount()
  }
})

test('the keys work in either case and as the Korean layout types them', async () => {
  const typed: Record<string, string[]> = {
    j: ['j'],
    J: ['j'],
    'ㅓ': ['j'],
    k: ['k'],
    K: ['k'],
    'ㅏ': ['k'],
    d: ['d'],
    D: ['d'],
    'ㅇ': ['d'],
    A: ['a'],
    'ㅁ': ['a'],
    // A syllable the IME composed, read back into the keys typed.
    '아': ['d', 'k'],
    '어': ['d', 'j'],
    '마': ['a', 'k'],
    '머': ['a', 'j'],
    '앙': ['d', 'k', 'd'],
    '멈': ['a', 'j', 'a'],
  }

  for (const [key, keys] of Object.entries(typed)) {
    expect(keysOf(key)).toEqual(keys)
  }

  // Any other key goes on to the pane: another letter or jamo, a syllable
  // with one, a special key. So does a plain `a`, which the add Button's
  // hotkey presses: one add for one key.
  for (const key of ['a', 'x', 'ㄱ', 'ㅗ', '가', '오', '와', '안', '앆', 'return', 'ab', '']) {
    expect(keysOf(key)).toBeUndefined()
  }
})

test('a composed syllable acts as its keys, in order, `a` adding the selection', async () => {
  // `ㅁ` then `ㅏ`, arriving as `마`: add, then the cursor up.
  const pane = own(THREE, 3, { text: '넷', requestId: 'msg-4' })

  for (const key of keysOf('마') ?? []) {
    await actOnKey(pane.$, key)
  }

  expect(pane.texts()).toEqual(['하나', '둘', '셋', '넷'])
  expect(pane.toasts).toEqual(['북마크를 추가했습니다 (4개).'])
  expect(pane.cursor()).toBe(2)

  // `a` adds with nothing there yet too, and says so when nothing is selected.
  const empty = own([], undefined, { text: '처음', requestId: 'msg-1' })
  await actOnKey(empty.$, 'a')
  expect(empty.texts()).toEqual(['처음'])
  expect(empty.keptAs).toEqual(['transcript'])

  const none = own([])
  await actOnKey(none.$, 'a')
  expect(none.toasts[0]).toMatch(/선택한 텍스트가 없습니다/)
})

type Drawn = { type: string; props: Record<string, unknown>; children: unknown[] }

// The background of a key's chip in the keys row: the part of the hint
// that is the key alone.
const chipOf = (hint: { children: unknown[] } | undefined) =>
  (hint?.children as Drawn[] | undefined)?.find(one => one.children.join('') === 'a')?.props
    .backgroundColor

// The color of a key's label in the keys row: the part after the chip.
const labelOf = (hint: { children: unknown[] } | undefined) =>
  (hint?.children as Drawn[] | undefined)?.find(one => one.children.join('') === ' add')?.props
    .color

// What the pane paints, off its tree: the MARCS badge and its text, a rule,
// the cursor's badge, a key, a number off the cursor, a delete mark, a
// bookmark's text, and what is said about it (its time, the count, a key's
// label).
const paletteOn = async <P extends RenderSurface>(ui: Mounted<P, 'Pane'>) => ({
  badge: (await ui.find({ type: 'Text', text: ' MARCS ' }))?.props.backgroundColor,
  onBadge: (await ui.find({ type: 'Text', text: ' MARCS ' }))?.props.color,
  rule: (await ui.find({ type: 'Text', text: /^─+$/ }))?.props.color,
  cursor: (await ui.findAll({ type: 'Text', text: /^\d{2,}$/ })).find(
    one => one.props.backgroundColor !== undefined,
  )?.props.backgroundColor,
  key: chipOf(await ui.find({ type: 'Text', text: '▐a▌ add' })),
  number: (await ui.find({ type: 'Text', text: '02' }))?.props.color,
  remove: (await ui.find({ type: 'Text', text: '✕' }))?.props.color,
  text: (await ui.find({ type: 'Text', text: '하나' }))?.props.color,
  muted: [
    (await ui.find({ type: 'Text', text: '--:--' }))?.props.color ??
      (await ui.find({ type: 'Text', text: /^\d{2}:\d{2}$/ }))?.props.color,
    (await ui.find({ type: 'Text', text: /saved$/ }))?.props.color,
    labelOf(await ui.find({ type: 'Text', text: '▐a▌ add' })),
  ],
})

const paletteOf = (scheme: 'dark' | 'light') => {
  const colors = PALETTES[scheme]

  return {
    badge: colors.pink,
    onBadge: colors.ink,
    rule: colors.lavender,
    cursor: colors.mint,
    key: colors.yellow,
    number: colors.pinkText,
    remove: colors.pinkText,
    text: colors.text,
    muted: [colors.muted, colors.muted, colors.muted],
  }
}

// Wide enough that the keys row shows `a`.
const WIDE = { ...PANE, props: { ...PANE.props, bodyColumns: 96 } } as const

test('the pane draws the dark palette unless the theme is a light one', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나', '둘'])
  const themes = [
    ['auto', 'dark'],
    ['dark', 'dark'],
    ['dark-daltonized', 'dark'],
    ['dark-ansi', 'dark'],
    ['light', 'light'],
    ['light-daltonized', 'light'],
    ['light-ansi', 'light'],
  ] as const

  for (const [theme, scheme] of themes) {
    seen.theme = theme
    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...WIDE, surface })
      expect(await paletteOn(ui)).toEqual(paletteOf(scheme))
      await ui.unmount()
    }
  }

  // The add Button is primary: the terminal draws it in the lavender of the
  // pane's divider, whatever the scheme.
  const ui = await $.ui.mount({ ...WIDE, surface: 'terminal' })
  expect((await ui.find({ key: 'add' }))?.props).toMatchObject({ variant: 'primary', hotkey: 'a' })
  await ui.unmount()

  // No theme to read is the dark palette too.
  expect(schemeOf(undefined)).toBe('dark')
  expect(schemeOf(true)).toBe('dark')
})

test('a theme changed mid-session redraws the pane in its palette', async ($, on) => {
  const seen = world(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await addAll($, seen, ['하나', '둘'])
  const ui = await $.ui.mount({ ...WIDE, surface: 'terminal' })
  expect(await paletteOn(ui)).toEqual(paletteOf('dark'))

  expect(await pickTheme($, 'light-ansi', 'auto')).toEqual({ value: 'light-ansi' })
  expect(await paletteOn(ui)).toEqual(paletteOf('light'))

  await pickTheme($, 'auto', 'light-ansi')
  expect(await paletteOn(ui)).toEqual(paletteOf('dark'))
  await ui.unmount()
})

// A machine for `localZone`: its `TZ`, and where /etc/localtime leads; one
// left out is missing, as /etc/localtime is on Windows.
const machine = (found: { tz?: string; localtime?: string }) => {
  const fake = {
    env: { get: async (name: string) => (name === 'TZ' ? found.tz : undefined) },
    fs: {
      stat: async (path: string) => {
        if (found.localtime === undefined) {
          throw new Error(`stat ${path} failed: ENOENT`)
        }

        return { kind: 'file', size: 0, mtimeMs: 0, isLink: true, realPath: found.localtime }
      },
    },
  }

  return fake as unknown as EngineInterface
}

test("the zone is TZ's, else the one /etc/localtime links to", async () => {
  const cases = [
    [{ tz: 'Asia/Seoul', localtime: '/usr/share/zoneinfo/Etc/UTC' }, 'Asia/Seoul'],
    // Windows has no /etc/localtime: only `TZ` names its zone.
    [{ tz: 'Europe/Paris' }, 'Europe/Paris'],
    // A POSIX `TZ` names no zone: the link stands.
    [{ tz: 'KST-9', localtime: '/usr/share/zoneinfo/Asia/Seoul' }, 'Asia/Seoul'],
    // macOS, its folders as releases have named them.
    [{ localtime: '/private/var/db/timezone/zoneinfo/America/New_York' }, 'America/New_York'],
    [{ localtime: '/usr/share/zoneinfo.default/Asia/Seoul' }, 'Asia/Seoul'],
    [{ localtime: '/private/var/db/timezone/tz/2024b.1.0/zoneinfo/Asia/Tokyo' }, 'Asia/Tokyo'],
    [{ localtime: '/usr/share/zoneinfo/posix/Europe/Berlin' }, 'Europe/Berlin'],
    // A copy of the zone's file where the link would be says nothing.
    [{ localtime: '/etc/localtime' }, ''],
  ] as const

  for (const [found, zone] of cases) {
    expect(await localZone(machine(found))).toBe(zone)
  }

  // Nothing to read, as on Windows without `TZ`: it rejects, and the start
  // leaves UTC.
  await expect(localZone(machine({}))).rejects.toThrow('ENOENT')
  await expect(localZone(machine({ tz: 'KST-9' }))).rejects.toThrow('ENOENT')
})

const MACHINES = [
  { name: 'macOS or Linux', env: {}, realPath: '/usr/share/zoneinfo/Asia/Seoul', at: '13:12' },
  { name: 'Windows with TZ', env: { TZ: 'Asia/Kolkata' }, realPath: undefined, at: '09:42' },
  { name: 'Windows', env: {}, realPath: undefined, at: '04:12' },
] as const

for (const { name, env, realPath, at } of MACHINES) {
  test(`a bookmark shows when it was added on the machine's clock (${name})`, async ($, on) => {
    const seen = world(on)
    mock.env(on, env)

    // Answered only where /etc/localtime is; the kit rejects the rest.
    if (realPath !== undefined) {
      on('fs.stat', () => ({ value: { kind: 'file', size: 0, mtimeMs: 0, isLink: true, realPath } }))
    }

    await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
    await seen.clock.settle()

    seen.selection = ROW
    await run($, 'marcs-add')
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: at })).toBeDefined()
    await ui.unmount()
  })
}

test('a zone this environment does not know draws the times in UTC', async ($, on) => {
  const seen = world(on)
  on('state.get', (_, e, next) =>
    e.key === 'zone' ? { value: { value: '+99:99', version: 1 } } : next(e),
  )
  seen.selection = ROW
  await run($, 'marcs-add')

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '04:12' })).toBeDefined()
  await ui.unmount()
})

// A table as Claude Code draws it in the transcript, a cell too long for
// its column on two lines, each Hangul two columns wide.
const BOX = [
  '┌─────┬────────────────┬──────────────────────┐',
  '│ #   │ 질문           │ 필요한 기록          │',
  '├─────┼────────────────┼──────────────────────┤',
  '│ 1   │ 무엇을, 왜     │ goal, 범위, 사용자   │',
  '│     │ 하려던 건가    │ 요청 원문            │',
  '├─────┼────────────────┼──────────────────────┤',
  '│ 2   │ 어디까지 왔나  │ task 상태와 evidence │',
  '└─────┴────────────────┴──────────────────────┘',
]

const MARKDOWN = [
  '| 키 | 동작 |',
  '| :--- | --- |',
  '| Esc | 닫는다 |',
  '| 클릭 | 원문을 \\| 넓게 연다 |',
  '|  | 빈 칸 |',
]

// A table with a sentence before it and one after, as a drag across them
// selects it.
const AROUND = ['앞 문장', '', ...BOX, '', '뒤 문장'].join('\n')

test('a box table is read whole, a cell of several lines too', () => {
  expect(partsOf(BOX.join('\n'))).toEqual([{ table: BOX }])
  // Spaces a selection leaves at the ends of lines change nothing.
  expect(partsOf(BOX.map(line => `${line}  `).join('\n'))).toEqual([{ table: BOX }])
  expect(partsOf(AROUND)).toEqual([
    { text: '앞 문장\n' },
    { table: BOX },
    { text: '\n뒤 문장' },
  ])
})

test('a markdown table is read whole, a `\\|` kept in its cell', () => {
  expect(partsOf(['위', ...MARKDOWN].join('\n'))).toEqual([
    { text: '위' },
    { table: MARKDOWN },
  ])
})

test('what is not a whole table stays the text it was', () => {
  const texts = {
    tree: ['bookmarcs/', '├── hooks/', '│   ├── hooks.json', '│   └── register.tsx', '└── README.md'],
    pipes: ['`a | b`처럼 pipe를 쓴다', '| 이 줄만 |로 시작한다 |', '끝'],
    'markdown without its delimiter': ['| a | b |', '| c | d |'],
    'markdown of uneven rows': ['| a | b |', '| --- | --- |', '| c |'],
    'markdown of names alone': ['| a | b |', '| --- | --- |'],
    'from a border inside': BOX.slice(2),
    'from a cell inside': ['필요한 기록          │', ...BOX.slice(2)],
    'without its bottom': BOX.slice(0, -1),
    'without its top': BOX.slice(1),
    // Padded a character a column: its `│`s stand apart once Hangul is two.
    'aligned by characters': [
      '┌─────┬────────────────┬──────────────────────┐',
      '│ #   │ 질문             │ 필요한 기록               │',
      '├─────┼────────────────┼──────────────────────┤',
      '│ 2   │ 어디까지 왔나        │ task 상태와 evidence    │',
      '└─────┴────────────────┴──────────────────────┘',
    ],
    'a column out of line': [
      '┌─────┬──────┐',
      '│ a   │ b    │',
      '├─────┼──────┤',
      '│ c  │ d     │',
      '└─────┴──────┘',
    ],
    'boxes side by side': ['┌─────┐   ┌─────┐', '│ A   │──▶│ B   │', '└─────┘   └─────┘'],
    'a box of one column': ['┌──────┐', '│ 메모 │', '├──────┤', '│ 내용 │', '└──────┘'],
    'names alone': [BOX[0] ?? '', BOX[1] ?? '', BOX[7] ?? ''],
  }

  for (const lines of Object.values(texts)) {
    const text = lines.join('\n')

    expect(partsOf(text)).toEqual([{ text }])
  }
})

// The Texts an element holds, in order, as its children describe them.
const textsIn = (children: readonly unknown[]): Drawn[] =>
  children.flatMap(child =>
    typeof child !== 'object' || child === null
      ? []
      : (child as Drawn).type === 'Text'
        ? [child as Drawn]
        : textsIn((child as Drawn).children),
  )

// A bookmark's Texts under its number and time: what each says and whether
// it wraps.
const linesOn = async <P extends RenderSurface>(ui: Mounted<P, 'Pane'>, id: number) =>
  textsIn((await ui.find({ key: `jump:${id}` }))?.children ?? [])
    .slice(2)
    .map(one => ({ text: one.children.join(''), wrap: one.props.wrap }))

// The lines a table and the text around it are drawn in, as AROUND has them.
const AROUND_LINES = [
  { text: '앞 문장\n', wrap: 'wrap' },
  ...BOX.map(text => ({ text, wrap: 'truncate-end' })),
  { text: '\n뒤 문장', wrap: 'wrap' },
]

test('a table is drawn as it was dragged, its lines cut at the edge rather than wrapped', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나', AROUND, MARKDOWN.join('\n')])

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    // Each a line of its own, the text around it wrapping; the whole is the
    // bookmark's one Button.
    expect(await linesOn(ui, 1)).toEqual([{ text: '하나', wrap: 'wrap' }])
    expect(await linesOn(ui, 2)).toEqual(AROUND_LINES)
    expect(await linesOn(ui, 3)).toEqual(MARKDOWN.map(text => ({ text, wrap: 'truncate-end' })))
    const keys = (await ui.findAll({ type: 'Button' })).map(one => one.key ?? '')
    expect(keys.filter(key => /:\d+:/.test(key))).toEqual([])
    // A bookmark holding a table has an expand mark beside its delete mark.
    expect(await ui.find({ key: 'view:1' })).toBeUndefined()
    expect((await ui.find({ type: 'Button', key: 'view:2' }))?.text).toBe('⤢')
    expect((await ui.find({ type: 'Button', key: 'view:3' }))?.text).toBe('⤢')
    await ui.unmount()
  }
})

test('a table that does not read whole is drawn as it was, wrapping', async ($, on) => {
  const seen = world(on)
  const broken = ['앞 문장', ...BOX.slice(0, -1)].join('\n')
  await addAll($, seen, [broken])

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await linesOn(ui, 1)).toEqual([{ text: broken, wrap: 'wrap' }])
    expect(await ui.find({ key: 'view:1' })).toBeUndefined()
    await ui.unmount()
  }
})

const VIEW_PANE = {
  plugin: 'bookmarcs',
  component: 'Pane',
  requestId: 'bookmarcs-view',
  props: { ...PANE.props, title: '크게 보기', isFocused: true, bodyColumns: 30, placement: 'full' },
} as const

// A fresh install keeps no width the person dragged the dock to: each open
// of the bookmarks pane asks for one, the view's whole window none.
test('each open of the pane asks the dock for its width, the view none', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, [AROUND])

  // Another plugin's pane in front: a retitle, then an open asking the keys.
  seen.isShown = false
  await run($, 'marcs')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'view:1' })

  expect(seen.opened.map(one => [one.id, one.columns])).toEqual([
    ['bookmarcs', 56],
    ['bookmarcs', 56],
    ['bookmarcs', 56],
    ['bookmarcs-view', undefined],
  ])
  await ui.unmount()
})

test('the expand mark opens the whole bookmark in a pane of the window', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나', AROUND])
  const before = seen.stored

  for (const surface of SURFACES) {
    seen.opened = []
    const ui = await $.ui.mount({ ...PANE, surface })

    await ui.press({ key: 'view:2' })
    expect(seen.opened).toHaveLength(1)
    expect(seen.opened[0]).toMatchObject({
      id: 'bookmarcs-view',
      title: '크게 보기',
      placement: 'full',
      focus: true,
      closeOnEscape: true,
    })
    // The bookmarks pane stays open behind it, the bookmarks and the cursor
    // as they were.
    expect(seen.panes).toEqual(['bookmarcs', 'bookmarcs-view'])
    expect(seen.stored).toBe(before)
    expect(await cursorOn(ui)).toBe('01')

    // All of it, not the table alone, drawn as the bookmark draws it.
    const view = await $.ui.mount({ ...VIEW_PANE, surface })
    const texts = (await view.findAll({ type: 'Text' })).map(one => ({
      text: one.text,
      wrap: one.props.wrap,
    }))
    expect(texts[0]?.text).toBe('esc 닫기')
    expect(texts.slice(1)).toEqual(AROUND_LINES)

    await view.press({ key: 'close' })
    expect(seen.panes).toEqual(['bookmarcs'])
    expect(seen.stored).toBe(before)
    await view.unmount()
    await ui.unmount()
  }
})

test('a view the terminal gives no keys is closed again, the person told why', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, [AROUND])
  const before = seen.stored

  // The bookmarks pane holding the keys, the terminal opens the view behind
  // it; text waiting in the composer, as a tab beside it, shown.
  for (const [held, props] of [
    ['isKeyboardHeld', FOCUSED],
    ['hasDraft', PANE],
  ] as const) {
    const ui = await $.ui.mount({ ...props, surface: 'terminal' })
    seen[held] = true
    seen.toasts = []
    await ui.press({ key: 'view:1' })
    expect(seen.panes).toEqual(['bookmarcs'])
    expect(seen.toasts).toEqual([expect.stringMatching(/입력창을 비운 뒤 ⤢를 마우스로 누르세요/)])
    expect(seen.stored).toBe(before)
    seen[held] = false
    await ui.unmount()
  }
})

test('the ring on the expand mark makes its bookmark the cursor', async ($, on) => {
  const seen = world(on)
  await addAll($, seen, ['하나', AROUND])
  const ui = await $.ui.mount({ ...FOCUSED, surface: 'terminal' })

  await ringOn($, 'view:2')
  expect(await cursorOn(ui)).toBe('02')
  expect(seen.ring).toBe('view:2')
  await ui.unmount()
})

// The person's prompt box: what it holds, and whether it takes a fill.
const promptBox = (on: On) => {
  const box = { text: '', isRefused: false }
  on('prompt.read', () => ({ value: { text: box.text, cursor: box.text.length } }))
  on('prompt.fill', (_, e) => {
    if (box.isRefused) {
      return { isFilled: false, refusal: 'dialog' }
    }

    box.text = e.mode === 'append' ? box.text + e.text : e.text

    return { isFilled: true }
  })

  return box
}

test('comments pile up, one a drag, and go to the prompt box together', async ($, on) => {
  const seen = world(on)
  const box = promptBox(on)

  seen.selection = { text: 'B안은 구조가 단순하다  \n대신 시간이 더 걸린다', requestId: 'msg-1' }
  await run($, 'marcs-ask', ' 얼마나 더 걸리나요? ')
  seen.selection = { text: '캐시를 둔다', requestId: 'msg-2' }
  await run($, 'marcs-ask', '무효화는 언제?')

  expect(seen.toasts).toEqual([
    expect.stringMatching(/코멘트를 추가했습니다 \(1개\)/),
    expect.stringMatching(/코멘트를 추가했습니다 \(2개\)/),
  ])
  expect(seen.panes).toEqual(['bookmarcs'])
  expect(seen.stored).toEqual([])

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await ui.find({ type: 'Text', text: /무효화/ }))?.text).toBe('무효화는 언제?')
  expect((await ui.find({ type: 'Text', text: /^▎ 캐시/ }))?.text).toBe('▎ 캐시를 둔다')

  // Refused, the comments stay.
  box.isRefused = true
  await ui.press({ key: 'send' })
  expect(await ui.find({ type: 'Text', text: /무효화/ })).toBeDefined()

  box.isRefused = false
  box.text = '몇 가지 질문:'
  await run($, 'marcs-send')
  expect(box.text).toBe(
    '몇 가지 질문:\n\n> B안은 구조가 단순하다\n> 대신 시간이 더 걸린다\n\n얼마나 더 걸리나요?\n\n> 캐시를 둔다\n\n무효화는 언제?',
  )
  expect(await ui.find({ type: 'Text', text: /무효화/ })).toBeUndefined()
  expect(seen.toasts.at(-1)).toMatch(/코멘트 2개를 입력창에 넣었습니다/)

  await run($, 'marcs-send')
  expect(seen.toasts.at(-1)).toMatch(/보낼 코멘트가 없습니다/)
  await ui.unmount()
})

test('/marcs-ask with no note takes it in the pane, the selection held', async ($, on) => {
  const seen = world(on)
  const box = promptBox(on)

  await run($, 'marcs-ask')
  expect(seen.toasts).toEqual([expect.stringMatching(/선택한 텍스트가 없습니다/)])

  seen.selection = { text: '여러 row' }
  await run($, 'marcs-ask', '왜?')
  expect(seen.toasts.at(-1)).toMatch(/한 메시지\(row\) 안의 선택만 코멘트를 달 수 있습니다/)

  seen.selection = ROW
  await run($, 'marcs-ask')
  expect(seen.opens).toEqual([true])
  seen.selection = undefined

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Input' })).toBeDefined()
  await ui.input({ key: 'note', kind: 'submit', text: '  ' })
  expect(seen.toasts.at(-1)).toMatch(/코멘트가 비어 있습니다/)
  await ui.input({ key: 'note', kind: 'submit', text: '어디까지가 합의인가요?' })
  expect(await ui.find({ type: 'Input' })).toBeUndefined()

  await ui.press({ key: 'unask:1' })
  await ui.press({ key: 'send' })
  expect(box.text).toBe('')

  seen.selection = ROW
  await ui.press({ key: 'ask' })
  await ui.input({ key: 'note', kind: 'submit', text: '어디까지가 합의인가요?' })
  await ui.press({ key: 'send' })
  expect(box.text).toBe(`> ${ROW.text}\n\n어디까지가 합의인가요?`)
  await ui.unmount()
})

test('while a note is taken the pane lets every key go on to the Input', () => {
  // Wherever the ring was last seen: `마` typed there is not `a` then `k`.
  expect(goesOn({}, { isAsking: true })).toBe(true)
  expect(goesOn({}, { isAsking: false })).toBe(false)
  expect(goesOn({ ctrl: true }, { isAsking: false })).toBe(true)
  expect(goesOn({ meta: true }, { isAsking: false })).toBe(true)
})

test('a comment reads as its quote, each line quoted, then the note', () => {
  expect(
    promptOf([{ id: 1, requestId: 'r', quote: ' a \n b\n', note: '왜?', addedAt: 0 }]),
  ).toBe('> a\n>  b\n\n왜?')
})
