import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Asking, Bookmark, Comment } from '../types'

const PANE = 'bookmarcs'
const TITLE = '북마크'
// The body columns the pane asks the dock for at each open: a width the
// person dragged the dock to wins, and a fresh install, which keeps none,
// would open it some 23 columns narrow.
const DOCK_COLUMNS = 56
// The pane a bookmark's expand mark opens its whole text in, the whole window.
const VIEW_PANE = 'bookmarcs-view'
const VIEW_TITLE = '크게 보기'
// Change the tag when a bookmark's fields change so that a value an earlier
// version kept in a transcript, which a resume brings back, no longer fits:
// the tag is how this code declines it. `addedAt` is optional, so those still
// fit and keep showing.
const SHAPE = 'bookmarks-1'

const bookmarks = atom({ plugin: 'bookmarcs', key: 'bookmarks' } as const, [], {
  shape: SHAPE,
})
// The bookmark the pane's keys act on, by id: the one the focus ring last
// stood on or a click pressed, or the first while no bookmark has that id.
const cursor = atom({ plugin: 'bookmarcs', key: 'cursor' } as const, 0)
// The element the pane's focus ring last landed on, by key ('' for the
// engine's own stops): what Enter would press. Kept in state for a reload,
// which starts `shown` anew.
const ring = atom({ plugin: 'bookmarcs', key: 'ring' } as const, '')
// Kept in memory for the session, and asked again at each start: which
// palette the person's theme calls for, and the machine's time zone.
const scheme = atom({ plugin: 'bookmarcs', key: 'scheme' } as const, 'dark')
const zone = atom({ plugin: 'bookmarcs', key: 'zone' } as const, '')
// The text of the bookmark the view pane shows, as it was dragged.
const view = atom({ plugin: 'bookmarcs', key: 'view' } as const, '')
// The comments not yet sent: each a dragged quote and the person's note on
// it. Kept with the transcript as the bookmarks are, and emptied by a send.
const COMMENTS_SHAPE = 'comments-1'
const comments = atom({ plugin: 'bookmarcs', key: 'comments' } as const, [], {
  shape: COMMENTS_SHAPE,
})
// The selection the pane's Input is taking a note for; none while `quote`
// is ''.
const NOT_ASKING: Asking = { requestId: '', quote: '' }
const asking = atom({ plugin: 'bookmarcs', key: 'asking' } as const, NOT_ASKING)
// The key of the Input that takes a note. While it is drawn the pane's
// letter keys are typing.
const NOTE = 'note'

// What the pane drew last (the render hook's) and where its focus ring is
// (the `ui.focus` hook's and focusOn's), held here so a key is answered at
// once. The engine waits 50 ms for a `ui.key` answer, its `$` calls
// included, then lets the key go on: Enter presses what the ring is on, the
// delete mark too, and a letter goes to the prompt with the keyboard.
type Shown = { list: readonly Bookmark[]; cursor: number; ring: string; isAsking: boolean }
const shown: Shown = { list: [], cursor: 0, ring: '', isAsking: false }

// The pane's keys, acted on one after another in the order pressed, once
// their hook has answered (Shown says why it does not wait for them).
let acting = Promise.resolve()
const inTurn = (act: () => Promise<void>) => {
  acting = acting.then(act).catch(() => undefined)
}

// Every color the pane paints, one set for each scheme: glow's neon pastels
// (pink, mint, yellow) at the tone of the lavender Claude Code draws the
// pane's divider and the add Button in (`#B1B9F9` dark, `#5769F7` light),
// which the rules take. Pink fills the MARCS badge, `pinkText` draws the
// numbers and the delete mark; mint fills the cursor's badge, yellow the
// keys; ink is the text on every fill. `text` is a bookmark's own words and
// `muted` what is said about them (times, the count, what a key does), each
// at least 4.5:1 on the pane's ground, the floor under which the terminal
// lightens a color itself. On a light ground the fills deepen to show and
// the text darkens. Exported for the tests.
export const PALETTES = {
  dark: {
    pink: '#FF99C3',
    pinkText: '#FF99C3',
    mint: '#89F0CB',
    yellow: '#FFF68F',
    lavender: '#B1B9F9',
    ink: '#1A1A2E',
    text: '#E8E9F7',
    muted: '#8B8FB3',
  },
  light: {
    pink: '#FF99C3',
    pinkText: '#D43083',
    mint: '#19DDAA',
    yellow: '#F4BF16',
    lavender: '#5769F7',
    ink: '#1A1A2E',
    text: '#24243A',
    muted: '#666988',
  },
} as const

// The row band is a theme key: the band Claude Code paints under a hovered
// message, which unlike `userMessageBackground` stands apart from the pane's
// own ground in the light theme too; a theme without it paints no band (the
// cursor's badge still marks it).
const BAND = 'userMessageBackgroundHover'

// The person's theme, as the `/config` row holds it: only a light one
// (`light`, `light-daltonized`, `light-ansi`) draws the light palette;
// `auto`, the dark ones and anything else draw the dark.
export const schemeOf = (theme: unknown) =>
  typeof theme === 'string' && theme.startsWith('light') ? 'light' : 'dark'

const readTheme = async ($: EngineInterface) => {
  const row = (await $.config.list()).find(one => one.key === 'theme')

  await update($, scheme, () => schemeOf(row?.value))
}

const isZone = (name: string) => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name })

    return true
  } catch {
    return false
  }
}

// The machine's time zone, which the hooks' own environment does not see: it
// reads every time as UTC. `TZ` when it names a zone; else the zone
// `/etc/localtime` links into (macOS, Linux; on macOS the folder may be
// `zoneinfo.default`). '' when none is found, as on Windows without `TZ`,
// where the file is missing and the call rejects. Exported for the tests:
// their kit has no machine.
export const localZone = async ($: EngineInterface) => {
  const tz = (await $.env.get('TZ')) ?? ''

  if (isZone(tz)) {
    return tz
  }

  const { realPath = '' } = await $.fs.stat('/etc/localtime', { resolve: true })
  const name = /zoneinfo[^/]*\/(?:posix\/|right\/)?(.+)$/.exec(realPath)?.[1] ?? ''

  return isZone(name) ? name : ''
}

type Added = { isAdded: boolean; message: string }

// The person's selection when it lies in one transcript row, else why not;
// `verb` is what was to be done with it (`북마크할`).
const selectionIn = async (
  $: EngineInterface,
  verb: string,
): Promise<{ requestId: string; text: string } | { message: string }> => {
  const selected = await $.ui.selection()

  if (selected === undefined || selected.text.trim() === '') {
    return {
      message:
        '선택한 텍스트가 없습니다. fullscreen transcript에서 텍스트를 드래그한 뒤 다시 시도하세요.',
    }
  }

  const { requestId, text } = selected

  if (requestId === undefined) {
    return {
      message: `한 메시지(row) 안의 선택만 ${verb} 수 있습니다. 여러 row에 걸친 선택, prompt나 pane 안의 선택, 화면에서 멀리 벗어난 row의 선택은 위치를 알 수 없어 추가하지 않습니다.`,
    }
  }

  return { requestId, text }
}

const addSelection = async ($: EngineInterface): Promise<Added> => {
  const selected = await selectionIn($, '북마크할')

  if ('message' in selected) {
    return { isAdded: false, message: selected.message }
  }

  const { requestId, text } = selected

  const addedAt = await $.clock.now()
  let added: Added = { isAdded: false, message: '' }

  try {
    await update(
      $,
      bookmarks,
      list => {
        if (list.some(one => one.requestId === requestId && one.text === text)) {
          added = { isAdded: false, message: '이미 북마크한 텍스트입니다.' }

          return list
        }

        const id = list.reduce((max, one) => Math.max(max, one.id), 0) + 1
        added = { isAdded: true, message: `북마크를 추가했습니다 (${list.length + 1}개).` }

        return [...list, { id, requestId, text, addedAt }]
      },
      { lasts: 'transcript' },
    )
  } catch (error) {
    // The host refuses a kept value past its bound (100,000 characters
    // serialized, the envelope included) and keeps what stood before.
    return {
      isAdded: false,
      message: `북마크를 저장하지 못해 추가하지 않았습니다. 북마크는 세션마다 모두 합쳐 약 100,000자까지 저장됩니다. 필요 없는 북마크를 지운 뒤 다시 시도하세요. (${error instanceof Error ? error.message : String(error)})`,
    }
  }

  return added
}

const isPaneShown = async ($: EngineInterface) =>
  (await $.ui.panes()).some(pane => pane.id === PANE && pane.isShown)

// Opens the pane, or brings it in front of another plugin's pane; says in a
// toast what stands in the way.
const showPane = async ($: EngineInterface) => {
  if (await isPaneShown($)) {
    return
  }

  const opened = await $.ui.open({ id: PANE, title: TITLE, columns: DOCK_COLUMNS })

  if (!opened.isPlaced) {
    $.ui.toast(`북마크 pane을 열지 못했습니다: ${opened.reason}`)

    return
  }

  if (await isPaneShown($)) {
    return
  }

  // Opening an open id only retitles it; `focus` is what raises a pane
  // (PaneOpenArgs), handing it the keys until Escape.
  await $.ui.open({ id: PANE, title: TITLE, columns: DOCK_COLUMNS, focus: true })

  if (!(await isPaneShown($))) {
    $.ui.toast('북마크 pane이 다른 pane 뒤에 열려 있습니다. pane 위쪽의 "북마크" tab을 누르면 보입니다.')
  }
}

// Exported for the tests: their kit has no transcript that could answer
// `$.ui.scroll` to a row, so they call it with a `$` of their own.
export const jumpTo = async ($: EngineInterface, bookmark: Bookmark) => {
  const { deny } = await $.ui.scroll({
    to: { requestId: bookmark.requestId },
    block: 'start',
  })

  if (deny !== undefined) {
    $.ui.toast(`원래 위치로 이동하지 못했습니다: ${deny}`)
  }
}

// A press on a bookmark: the transcript scrolls to it first, since a row
// moves only while the call answers the person's press; then it is the
// cursor. Exported for the tests, as `jumpTo` is.
export const pressBookmark = async ($: EngineInterface, bookmark: Bookmark) => {
  await jumpTo($, bookmark)
  await update($, cursor, () => bookmark.id)
}

// Where the cursor stands in the list: its bookmark's place, else the first.
const cursorIn = (list: readonly Bookmark[], id: number) =>
  Math.max(0, list.findIndex(one => one.id === id))

// Puts the focus ring on a bookmark (`id`), or where the pane drawn again
// puts it on another (`lands`, remove says how); denied while the pane does
// not hold the keys. A move that fails leaves the rest of the key to act.
// A move of the plugin's own raises none of its hooks, so where the ring
// went is kept here, as the `ui.focus` hook keeps the person's.
const focusOn = async ($: EngineInterface, id: number, lands = id) => {
  const { deny } = await $.ui
    .focus({ requestId: PANE, key: `jump:${id}` })
    .catch((error: unknown) => ({ deny: String(error) }))

  if (deny === undefined) {
    shown.ring = `jump:${lands}`
    await update($, ring, () => shown.ring)
  }
}

// The cursor stays on its bookmark; when that is the one deleted, it takes
// the bookmark now in its place, so `d` again deletes the next, or after the
// last row the one above, and the focus ring goes with it. The engine keeps
// the ring at its place in the pane's order when the pane draws again,
// whenever that drawing lands, and reads a move against what it has drawn:
// so the ring is put first where that place will be the cursor's row, on
// the deleted row's text, which the next row's takes, or on the row above,
// which nothing before it moves. Answers the cursor's bookmark after, if any.
const remove = async ($: EngineInterface, id: number) => {
  const before = await read($, bookmarks)
  const at = before.findIndex(one => one.id === id)
  const held = before[cursorIn(before, await read($, cursor))]
  const wasCursor = held?.id === id
  const next = before[at + 1]
  const after = wasCursor ? (next ?? before[at - 1]) : held

  if (wasCursor && after !== undefined) {
    await focusOn($, next === undefined ? after.id : id, after.id)
  }

  await update($, bookmarks, list => list.filter(one => one.id !== id), { lasts: 'transcript' })

  if (wasCursor && after !== undefined) {
    await update($, cursor, () => after.id)
  }

  return after
}

// Enter while the pane holds the keys. With the ring on a bookmark's row,
// its delete or expand mark too, it jumps to the cursor's bookmark (which
// the ring made that row), as the keys row says: deleting is `d` or a click
// on the mark, and the view a click on its mark. Anywhere else, the add
// Button or the pane's close mark, the engine presses what the ring is on.
// Whether it took the key, told from what the pane shows: the transcript's
// scroll is asked before anything is awaited, which takes the key however
// long it then runs, and the hook answers once it has run, since a scroll
// asked after the answer is no longer the person's. The cursor is the
// bookmark already. Exported for the tests: their kit raises no `ui.key`.
export const enterOn = async ($: EngineInterface, { list, cursor: id, ring: held }: Shown) => {
  const current = list[cursorIn(list, id)]

  if (!/^(?:jump|delete|view):\d+$/.test(held) || current === undefined) {
    return false
  }

  await jumpTo($, current)

  return true
}

// Adds the person's selection and says how it went: the add Button and `a`.
const addAndTell = async ($: EngineInterface) => {
  $.ui.toast((await addSelection($)).message)
}

// Brings an element of the comments into the pane's view, under however
// many bookmarks; a pane that cannot scroll there stays as it is.
const reveal = ($: EngineInterface, key: string) =>
  $.ui
    .scroll({ to: { key }, in: PANE, block: 'nearest' })
    .then(() => undefined)
    .catch(() => undefined)

// Keeps a comment: the quote as dragged, the spaces a selection leaves at
// its lines' ends dropped, and the note. Says how it went.
const addComment = async ($: EngineInterface, { requestId, quote }: Asking, note: string) => {
  const addedAt = await $.clock.now()
  let count = 0
  let added = 0

  try {
    await update(
      $,
      comments,
      list => {
        const id = list.reduce((max, one) => Math.max(max, one.id), 0) + 1
        count = list.length + 1
        added = id

        return [...list, { id, requestId, quote, note, addedAt }]
      },
      { lasts: 'transcript' },
    )
  } catch (error) {
    $.ui.toast(
      `코멘트를 저장하지 못했습니다. 쌓인 코멘트를 먼저 보내거나 지운 뒤 다시 시도하세요. (${error instanceof Error ? error.message : String(error)})`,
    )

    return false
  }

  $.ui.toast(`코멘트를 추가했습니다 (${count}개). /marcs-send로 한 번에 보냅니다.`)
  await reveal($, `ask:${added}`)

  return true
}

// Ends the note taking: the Input goes, and the letter keys are the pane's
// again.
const stopAsking = async ($: EngineInterface) => {
  await update($, asking, () => NOT_ASKING)

  if (shown.ring === NOTE) {
    shown.ring = ''
    await update($, ring, () => '')
  }
}

// Starts a comment on the person's selection. With a note it is kept at
// once; without, the pane's Input takes the note, the selection held till
// then, and the keys go to the pane for it.
const ask = async ($: EngineInterface, note: string) => {
  const selected = await selectionIn($, '코멘트를 달')

  if ('message' in selected) {
    $.ui.toast(selected.message)

    return
  }

  const held = { requestId: selected.requestId, quote: selected.text }

  if (note !== '') {
    await showPane($)
    await addComment($, held, note)

    return
  }

  await update($, asking, () => held)
  const opened = await $.ui.open({ id: PANE, title: TITLE, columns: DOCK_COLUMNS, focus: true })

  if (!opened.isPlaced) {
    await stopAsking($)
    $.ui.toast(`북마크 pane을 열지 못했습니다: ${opened.reason}`)

    return
  }

  const { deny } = await $.ui
    .focus({ requestId: PANE, key: NOTE })
    .catch((error: unknown) => ({ deny: String(error) }))

  if (deny === undefined) {
    shown.ring = NOTE
    await update($, ring, () => NOTE)
  } else {
    $.ui.toast('pane의 입력칸을 누르거나 ctrl+x tab으로 pane에 들어가 코멘트를 적으세요.')
  }

  await reveal($, NOTE)
}

// The Input's Enter: the note for the held selection.
const submitNote = async ($: EngineInterface, value: string) => {
  const held = await read($, asking)
  const note = value.trim()

  if (held.quote === '') {
    return
  }

  if (note === '') {
    $.ui.toast('코멘트가 비어 있습니다. 내용을 적고 Enter를 누르세요.')

    return
  }

  if (await addComment($, held, note)) {
    await stopAsking($)
  }
}

// The comments as one prompt: each quote as a markdown blockquote, a blank
// line, which ends the blockquote, and its note; a blank line between two.
// Exported for the tests.
export const promptOf = (list: readonly Comment[]) =>
  list
    .map(
      ({ quote, note }) =>
        `${quote
          .trim()
          .split('\n')
          .map(line => `> ${line.trimEnd()}`)
          .join('\n')}\n\n${note}`,
    )
    .join('\n\n')

// Puts the comments in the prompt box, after what the person has typed
// there, for them to read over and send; once there, the list is emptied.
const sendComments = async ($: EngineInterface) => {
  const list = await read($, comments)

  if (list.length === 0) {
    $.ui.toast('보낼 코멘트가 없습니다. 텍스트를 드래그한 뒤 /marcs-ask <코멘트>로 추가하세요.')

    return
  }

  const draft = (await $.prompt.read()).text
  const filled = await $.prompt.fill({
    text: `${draft.trim() === '' ? '' : '\n\n'}${promptOf(list)}`,
    mode: 'append',
  })

  if (!filled.isFilled) {
    $.ui.toast('입력창에 넣지 못했습니다. 열려 있는 dialog를 닫은 뒤 다시 시도하세요. 코멘트는 그대로 있습니다.')

    return
  }

  await update($, comments, () => [], { lasts: 'transcript' })
  $.ui.toast(`코멘트 ${list.length}개를 입력창에 넣었습니다. 확인한 뒤 Enter로 보내세요(pane에 있다면 먼저 Esc).`)
}

// While the pane holds the keys: `j`/`k` move the cursor and the ring with
// it, scrolling the pane to its row; `d` deletes the cursor's bookmark; `a`
// adds the selection. Exported for the tests: their kit raises no `ui.key`,
// so they call it with a `$` of their own.
export const actOnKey = async ($: EngineInterface, key: string) => {
  if (key === 'a') {
    await addAndTell($)

    return
  }

  const list = await read($, bookmarks)
  const at = cursorIn(list, await read($, cursor))
  const current = list[at]

  if (current === undefined) {
    return
  }

  if (key === 'd') {
    await remove($, current.id)

    return
  }

  const to = list[Math.min(list.length - 1, Math.max(0, at + (key === 'j' ? 1 : -1)))]

  if (to !== undefined) {
    await update($, cursor, () => to.id)
    await focusOn($, to.id)
    // Nothing promises the pane follows the ring to a row out of its view.
    await $.ui.scroll({ to: { key: `item:${to.id}` }, in: PANE, block: 'nearest' })
  }
}

// The pane's keys each `ui.key` stands for, in the order typed, so they work
// in either case and either input mode. The Korean 2-set layout types `j`,
// `k`, `d`, `a` as ㅓ, ㅏ, ㅇ, ㅁ, and its IME may join them into a syllable
// before the key comes (`d` then `k` comes as 아): a syllable of those alone
// stands for its keys. A plain `a` is left out: it is the add Button's
// hotkey, which presses it.
const TYPED = new Map([
  ['j', 'j'], ['J', 'j'], ['ㅓ', 'j'],
  ['k', 'k'], ['K', 'k'], ['ㅏ', 'k'],
  ['d', 'd'], ['D', 'd'], ['ㅇ', 'd'],
  ['A', 'a'], ['ㅁ', 'a'],
  ['아', 'dk'], ['앙', 'dkd'], ['암', 'dka'],
  ['어', 'dj'], ['엉', 'djd'], ['엄', 'dja'],
  ['마', 'ak'], ['망', 'akd'], ['맘', 'aka'],
  ['머', 'aj'], ['멍', 'ajd'], ['멈', 'aja'],
])

// Exported for the tests.
export const keysOf = (key: string) => TYPED.get(key)?.split('')

// Whether a key the pane would take goes on instead: a chord, or any key
// while the note's Input is drawn, where it is typing. Not by where the ring
// was last seen: that can trail the engine's, and a syllable an IME hands
// over mid-word (`마` of 마크) would add a bookmark instead of being typed.
// Exported for the tests.
export const goesOn = (
  { ctrl, meta }: { ctrl?: true; meta?: true },
  { isAsking }: Pick<Shown, 'isAsking'>,
) => Boolean(ctrl || meta || isAsking)

// A bookmark's text in parts: a run of text, or a table's lines as they
// were drawn, the spaces a selection leaves at their ends dropped.
// Exported for the tests.
export type Part = { text: string } | { table: string[] }

// The columns a character takes in the terminal: none for a mark joined to
// the one before, two for Hangul, CJK, full-width forms and most emoji, one
// for the rest. One measured wrong only keeps a table from being read as one.
const JOINED = /[\p{Mn}\p{Me}\p{Cf}]/u
const WIDE =
  /[\u1100-\u115F\u2E80-\u303E\u3041-\u33FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uA960-\uA97F\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6\u{1F300}-\u{1F64F}\u{1F900}-\u{1F9FF}\u{20000}-\u{3FFFD}]/u

const columnsOf = (char: string) => (JOINED.test(char) ? 0 : WIDE.test(char) ? 2 : 1)

// The columns a line's marks stand at, a mark being what `isMark` says.
const marksAt = (line: string, isMark: (char: string) => boolean) => {
  const at: number[] = []
  let column = 0

  for (const char of line) {
    if (isMark(char)) {
      at.push(column)
    }

    column += columnsOf(char)
  }

  return at
}

// The borders Claude Code draws a table with, above, between and below its
// rows: nothing else sits on one, not even a space.
const TOP = /^┌[─┬]+┐$/
const BETWEEN = /^├[─┼]+┤$/
const BOTTOM = /^└[─┴]+┘$/

const isJoint = (char: string) => char !== '─'

// A box table: a top border, rows of lines whose `│`s stand at the columns
// of the top border's joints, a border between each two rows and a bottom
// border, at least two columns and a row under the names. Each line inside
// the borders reads as `-`, a border between rows, `|`, a line of cells, or
// `?`, neither.
const isBoxTable = (lines: readonly string[]) => {
  const [top = '', ...inside] = lines
  const bottom = inside.pop() ?? ''
  const columns = marksAt(top, isJoint)
  const isAligned = (at: readonly number[]) =>
    at.length === columns.length && at.every((one, index) => one === columns[index])
  const kinds = inside
    .map(line =>
      BETWEEN.test(line) && isAligned(marksAt(line, isJoint))
        ? '-'
        : line.endsWith('│') && isAligned(marksAt(line, char => char === '│'))
          ? '|'
          : '?',
    )
    .join('')

  return (
    TOP.test(top) &&
    BOTTOM.test(bottom) &&
    isAligned(marksAt(bottom, isJoint)) &&
    columns.length >= 3 &&
    /^\|+(?:-\|+)+$/.test(kinds)
  )
}

// A markdown table: lines between `|`s, the second of hyphens (a colon at
// either end aligns), each of the same number of cells, at least two, and a
// row under the names. A `\|` is a `|` in its cell, which splits none.
const DELIMITER = /^:?-+:?$/

const markdownCellsOf = (line: string) =>
  line.length > 1 && line.endsWith('|') && !line.endsWith('\\|')
    ? line
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map(cell => cell.trim())
    : undefined

const isMarkdownTable = (lines: readonly string[]) => {
  const [names, delimiter, ...rows] = lines.map(markdownCellsOf)

  return (
    names !== undefined &&
    names.length >= 2 &&
    delimiter !== undefined &&
    delimiter.every(cell => DELIMITER.test(cell)) &&
    rows.length > 0 &&
    [delimiter, ...rows].every(cells => cells?.length === names.length)
  )
}

// The line each kind of table opens every line with, and what reads it.
const KINDS = [
  { edge: /^[│┌├└]/, isTable: isBoxTable },
  { edge: /^\|/, isTable: isMarkdownTable },
]

// A bookmark's text, its tables apart. A run of lines that each open with a
// table's edge is a table only when it reads as one whole table; anything
// short of that stays text as it was. Exported for the tests.
export const partsOf = (text: string): Part[] => {
  const lines = text.split('\n')
  const parts: Part[] = []
  let prose: string[] = []
  let at = 0

  while (at < lines.length) {
    const kind = KINDS.find(one => one.edge.test(lines[at] ?? ''))
    let end = at + 1

    while (kind !== undefined && end < lines.length && kind.edge.test(lines[end] ?? '')) {
      end += 1
    }

    const run = lines.slice(at, end)
    const table = run.map(line => line.trimEnd())

    if (kind?.isTable(table) !== true) {
      prose.push(...run)
    } else {
      if (prose.length > 0) {
        parts.push({ text: prose.join('\n') })
      }

      prose = []
      parts.push({ table })
    }

    at = end
  }

  return prose.length > 0 || parts.length === 0 ? [...parts, { text: prose.join('\n') }] : parts
}

// A bookmark's text as it was dragged, a Text a line of its tables and one
// for each run of text between them: the text wraps, and a table's line is
// cut at the edge with `…` rather than wrapped, which would break its
// columns apart.
const linesOf = (text: string) =>
  partsOf(text).flatMap((part): { text: string; wrap: 'wrap' | 'truncate-end' }[] =>
    'text' in part
      ? [{ text: part.text, wrap: 'wrap' }]
      : part.table.map(line => ({ text: line, wrap: 'truncate-end' })),
  )

// Shows a bookmark's whole text in a pane of the whole window, which Escape
// closes; the bookmarks pane stays open behind. A pane seated full holds
// the keys, and where the terminal refuses them (a pane holding the
// keyboard, text in the composer) it seats the view as a tab beside the
// bookmarks pane, or behind it: the view is closed again and the person
// told how to open it.
const openView = async ($: EngineInterface, text: string) => {
  await update($, view, () => text)
  const opened = await $.ui.open({
    id: VIEW_PANE,
    title: VIEW_TITLE,
    placement: 'full',
    focus: true,
    closeOnEscape: true,
  })

  if (!opened.isPlaced) {
    $.ui.toast(`크게 보기를 열지 못했습니다: ${opened.reason}`)

    return
  }

  if (!(await $.ui.panes()).some(pane => pane.id === VIEW_PANE && pane.isFocused)) {
    await $.ui.close({ id: VIEW_PANE })
    $.ui.toast('창 전체로 열지 못했습니다. Esc로 입력창으로 돌아가 입력창을 비운 뒤 ⤢를 마우스로 누르세요.')
  }
}

const twoDigits = (n: number) => String(n).padStart(2, '0')

// When a bookmark was added, as the clock on the wall reads in the zone
// (UTC for '' or a zone this environment does not know); an earlier version
// kept none.
const clockIn = (timeZone: string) => {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: isZone(timeZone) ? timeZone : 'UTC',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })

  return (addedAt: number | undefined) => (addedAt === undefined ? '--:--' : format.format(addedAt))
}

// The keys row, in the order drawn, each with its rank: where the row is too
// narrow, the highest rank goes first. The pane's keys need it focused.
const hintsFor = (isFocused: boolean, isEmpty: boolean, room: number) => {
  const all = [
    { key: 'ctrl+x tab', label: 'focus', rank: 0, isShown: !isFocused },
    { key: '↵', label: 'jump', rank: 1, isShown: !isEmpty },
    { key: 'a', label: 'add', rank: 4, isShown: true },
    { key: 'd', label: 'del', rank: 3, isShown: !isEmpty },
    { key: 'j/k', label: 'move', rank: 2, isShown: !isEmpty },
    { key: 'esc', label: 'back', rank: 5, isShown: isFocused },
  ]
  const widthOf = (hints: typeof all) =>
    hints.reduce((sum, one) => sum + `▐${one.key}▌ ${one.label}`.length, 0) +
    2 * Math.max(0, hints.length - 1)
  let shown = all.filter(one => one.isShown)

  while (shown.length > 0 && widthOf(shown) > room) {
    const highest = Math.max(...shown.map(one => one.rank))
    shown = shown.filter(one => one.rank !== highest)
  }

  return shown
}

// The header row in the most of its forms that fits, as the keys row drops
// keys: the add Button shortened, then the count without its word. Each
// is the badge, a gap, the count, a gap and the Button, which the terminal
// draws as `[ label ]`.
const headFor = (count: number, room: number) => {
  const shortest = { saved: `${count}`, add: '+' }
  const all = [
    { saved: `${count} saved`, add: '+ add' },
    { saved: `${count} saved`, add: '+' },
    shortest,
  ]
  const widthOf = (head: typeof shortest) =>
    ' MARCS '.length + 2 + head.saved.length + 1 + `[ ${head.add} ]`.length

  return all.find(head => widthOf(head) <= room) ?? shortest
}

const STEPS = [
  'transcript에서 한 메시지 안의 텍스트를 드래그합니다.',
  '/marcs를 입력하거나 [ + add ]를 누릅니다.',
  '북마크를 누르면 그 텍스트가 있던 메시지로 이동합니다.',
]

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'marcs-add',
      description: '드래그한 텍스트를 북마크에 추가하고 북마크 pane을 엽니다',
      immediate: true,
    })
    await $.command.register({
      name: 'marcs',
      description: '북마크 pane을 열거나 접습니다',
      immediate: true,
    })
    await $.command.register({
      name: 'marcs-ask',
      description: '드래그한 텍스트에 코멘트를 달아 쌓아 둡니다: /marcs-ask <코멘트>',
      immediate: true,
    })
    await $.command.register({
      name: 'marcs-send',
      description: '쌓아 둔 코멘트를 인용과 함께 입력창에 한 번에 넣습니다',
      immediate: true,
    })
    // A theme or a zone that cannot be read leaves the dark palette and UTC.
    // The zone is not waited for: the start needs none of it.
    await readTheme($).catch(() => undefined)
    shown.ring = await read($, ring)
    void localZone($)
      .then(found => update($, zone, () => found))
      .catch(() => undefined)

    return next(e)
  })

  // The person changing the theme mid-session, in `/config` or by a plugin.
  // A palette not redrawn leaves the theme set all the same.
  on('config.set', { key: 'theme' }, async ($, e, next) => {
    const set = await next(e)

    if (set.deny === undefined) {
      await update($, scheme, () => schemeOf(set.value))
    }

    return set
  }).catch(($, e, next) => next(e))

  // Each command answers in a toast, as the pane's add Button does, and
  // leaves the transcript no row: a row answered mid-turn goes to the model.
  on('command.run', { command: 'marcs-add' }, async $ => {
    const added = await addSelection($)
    $.ui.toast(added.message)

    if (added.isAdded) {
      await showPane($)
    }

    return {}
  })

  on('command.run', { command: 'marcs-ask' }, async ($, e) => {
    await ask($, e.args.trim())

    return {}
  })

  on('command.run', { command: 'marcs-send' }, async $ => {
    await sendComments($)

    return {}
  })

  on('command.run', { command: 'marcs' }, async $ => {
    if (await isPaneShown($)) {
      await $.ui.close({ id: PANE })

      return {}
    }

    await showPane($)

    return {}
  })

  // Where the person's ring lands is kept for Enter, and a bookmark's row
  // (Tab, a click) becomes the cursor: its text, its delete mark or its
  // expand mark. A hook that fails still lets the ring move.
  on('ui.focus', { component: 'Pane', requestId: PANE }, async ($, e, next) => {
    const was = shown.ring
    shown.ring = e.element ?? ''
    const moved = await next(e)

    if (moved.deny !== undefined) {
      shown.ring = was

      return moved
    }

    await update($, ring, () => e.element ?? '')
    const id = Number(/^(?:jump|delete|view):(\d+)$/.exec(e.element ?? '')?.[1])

    if (Number.isInteger(id)) {
      await update($, cursor, () => id)
    }

    return moved
  }).catch(($, e, next) => next(e))

  // The plugin takes `j`, `k`, `d` and `a` as TYPED spells them, and Enter
  // on a bookmark's row (enterOn), each answered at once (Shown). The arrows
  // stay the pane's scroll, and Escape returns to the prompt.
  on('ui.key', { component: 'Pane', requestId: PANE, key: [...TYPED.keys(), 'return', 'escape'] }, async ($, e, next) => {
    // Escape on the note's Input gives the comment up, and the keys go back
    // to the prompt as from anywhere in the pane.
    if (e.key === 'escape') {
      if (shown.ring === NOTE) {
        inTurn(() => stopAsking($))
      }

      return next(e)
    }

    // While the note's Input is drawn every key is its typing, Enter its
    // submit.
    if (goesOn(e, shown)) {
      return next(e)
    }

    if (e.key === 'return') {
      return (await enterOn($, shown)) ? {} : next(e)
    }

    const keys = keysOf(e.key)

    if (keys === undefined) {
      return next(e)
    }

    for (const key of keys) {
      inTurn(() => actOnKey($, key))
    }

    return {}
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const { Input } = $.ui.resolve(e)
    const list = await read($, bookmarks)
    const asks = await read($, comments)
    const held = await read($, asking)
    const isAsking = held.quote !== ''
    shown.isAsking = isAsking
    // The keys row while the ring is on the note's Input, where the pane's
    // letter keys are typing.
    const isNoting = isAsking && e.props.isFocused && (await read($, ring)) === NOTE
    const at = cursorIn(list, await read($, cursor))
    shown.list = list
    shown.cursor = list[at]?.id ?? 0
    const colors = PALETTES[await read($, scheme)]
    const clockOf = clockIn(await read($, zone))
    // One column at the left stays clear on every row: a bookmark's row is
    // a card Button, whose left column holds the bar the terminal draws
    // down the whole row under the focus ring or the pointer.
    const room = Math.max(1, e.props.bodyColumns - 1)
    const rule = (
      <Box paddingLeft={1}>
        <Text color={colors.lavender} wrap="truncate-end">
          {'─'.repeat(room)}
        </Text>
      </Box>
    )
    const head = headFor(list.length, room)

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between" paddingLeft={1} gap={1}>
          <Box flexDirection="row" gap={2}>
            <Text backgroundColor={colors.pink} color={colors.ink} weight="bold">
              {' MARCS '}
            </Text>
            <Text color={colors.muted}>{head.saved}</Text>
          </Box>
          {/* Primary: the terminal draws it in the divider's lavender. */}
          <Button key="add" variant="primary" hotkey={isAsking ? undefined : 'a'} onPress={() => addAndTell($)}>
            {head.add}
          </Button>
        </Box>
        {rule}
        <Box flexDirection="column" overflowY="scroll" gap={1}>
          {list.length === 0 && (
            <Box flexDirection="column" paddingLeft={1}>
              <Text color={colors.muted}>북마크가 없습니다.</Text>
              {STEPS.map((step, index) => (
                <Box flexDirection="row" gap={2}>
                  <Text color={colors.pinkText} weight="bold">
                    {twoDigits(index + 1)}
                  </Text>
                  <Text color={colors.text}>{step}</Text>
                </Box>
              ))}
            </Box>
          )}
          {list.map((bookmark, index) => {
            const isCursor = index === at
            const lines = linesOf(bookmark.text)
            const hasTable = lines.some(line => line.wrap === 'truncate-end')
            // A bookmark's text stands beside its marks: the card, a gap, the
            // expand mark of one with a table and a gap, the delete mark.
            const textColumns = Math.max(1, room - (hasTable ? 4 : 2))

            return (
              <Box
                key={`item:${bookmark.id}`}
                flexDirection="row"
                justifyContent="space-between"
                gap={1}
                backgroundColor={isCursor ? BAND : undefined}
                hover={{ backgroundColor: BAND }}
              >
                <Button
                  key={`jump:${bookmark.id}`}
                  plain
                  autoFocus={(isCursor && !isAsking) || undefined}
                  onPress={() => pressBookmark($, bookmark)}
                >
                  <Box flexDirection="column" width={textColumns}>
                    <Box flexDirection="row" gap={2}>
                      <Text
                        color={isCursor ? colors.ink : colors.pinkText}
                        backgroundColor={isCursor ? colors.mint : undefined}
                        weight="bold"
                      >
                        {twoDigits(index + 1)}
                      </Text>
                      <Text color={colors.muted}>{clockOf(bookmark.addedAt)}</Text>
                    </Box>
                    <Box flexDirection="column" paddingLeft={4}>
                      {lines.map(line => (
                        <Text color={colors.text} wrap={line.wrap}>
                          {line.text}
                        </Text>
                      ))}
                    </Box>
                  </Box>
                </Button>
                <Box flexDirection="row" gap={1}>
                  {hasTable && (
                    <Button
                      key={`view:${bookmark.id}`}
                      plain
                      onPress={() => openView($, bookmark.text)}
                    >
                      <Text color={colors.lavender}>⤢</Text>
                    </Button>
                  )}
                  <Button
                    key={`delete:${bookmark.id}`}
                    plain
                    onPress={() => remove($, bookmark.id)}
                  >
                    <Text color={colors.pinkText}>✕</Text>
                  </Button>
                </Box>
              </Box>
            )
          })}
          {/* The comments not yet sent, under the bookmarks. */}
          <Box key="asks" flexDirection="row" justifyContent="space-between" paddingLeft={1} gap={1}>
            <Box flexDirection="row" gap={2}>
              <Text backgroundColor={colors.yellow} color={colors.ink} weight="bold">
                {' ASKS '}
              </Text>
              <Text color={colors.muted}>{`${asks.length}`}</Text>
            </Box>
            <Box flexDirection="row" gap={1}>
              <Button key="ask" onPress={() => ask($, '')}>
                + ask
              </Button>
              <Button key="send" variant="primary" onPress={() => sendComments($)}>
                send
              </Button>
            </Box>
          </Box>
          {isAsking && (
            <Box flexDirection="column" paddingLeft={1}>
              <Box flexDirection="row" justifyContent="space-between" gap={1}>
                <Box width={Math.max(1, room - 2)}>
                  <Text color={colors.muted} wrap="truncate-end">
                    {`▎ ${held.quote.trim().replace(/\s+/g, ' ')}`}
                  </Text>
                </Box>
                <Button key="unask" plain onPress={() => stopAsking($)}>
                  <Text color={colors.pinkText}>✕</Text>
                </Button>
              </Box>
              <Input
                key={NOTE}
                autoFocus
                rows={2}
                placeholder="이 부분에 대한 코멘트"
                submitLabel="add"
                onSubmit={value => submitNote($, value)}
              />
            </Box>
          )}
          {asks.map(one => (
            <Box
              key={`ask:${one.id}`}
              flexDirection="row"
              justifyContent="space-between"
              paddingLeft={1}
              gap={1}
            >
              <Box flexDirection="column" width={Math.max(1, room - 2)}>
                <Text color={colors.muted} wrap="truncate-end">
                  {`▎ ${one.quote.trim().replace(/\s+/g, ' ')}`}
                </Text>
                <Text color={colors.text}>{one.note}</Text>
              </Box>
              <Button
                key={`unask:${one.id}`}
                plain
                onPress={() =>
                  update($, comments, all => all.filter(each => each.id !== one.id), {
                    lasts: 'transcript',
                  })
                }
              >
                <Text color={colors.pinkText}>✕</Text>
              </Button>
            </Box>
          ))}
        </Box>
        {rule}
        <Box flexDirection="row" paddingLeft={1} gap={2}>
          {(isNoting
            ? [
                { key: '↵', label: 'add' },
                { key: 'esc', label: 'cancel' },
              ]
            : hintsFor(e.props.isFocused, list.length === 0, room)
          ).map(hint => (
            <Text>
              <Text color={colors.yellow}>▐</Text>
              <Text backgroundColor={colors.yellow} color={colors.ink} weight="bold">
                {hint.key}
              </Text>
              <Text color={colors.yellow}>▌</Text>
              <Text color={colors.muted}>{` ${hint.label}`}</Text>
            </Text>
          ))}
        </Box>
      </Box>
    )
  })

  // The bookmark an expand mark opened, its whole text as the pane draws it,
  // with the window's width for its table's lines.
  on('ui.render', { component: 'Pane', requestId: VIEW_PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const colors = PALETTES[await read($, scheme)]

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" justifyContent="space-between" paddingLeft={1} gap={1}>
          <Text color={colors.muted}>esc 닫기</Text>
          <Button key="close" variant="primary" onPress={() => $.ui.close({ id: VIEW_PANE })}>
            닫기
          </Button>
        </Box>
        <Box flexDirection="column" overflowY="scroll" paddingLeft={1}>
          {linesOf(await read($, view)).map(line => (
            <Text color={colors.text} wrap={line.wrap}>
              {line.text}
            </Text>
          ))}
        </Box>
      </Box>
    )
  })
}
