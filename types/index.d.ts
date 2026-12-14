export type Bookmark = {
  /** Unique within the session's list: one more than the highest id in it. */
  id: number
  /** The transcript row the text was selected in, as `$.ui.scroll` takes it. */
  requestId: string
  text: string
  /**
   * When it was added, in milliseconds since the epoch. Absent on a bookmark
   * an earlier version kept, which the pane still draws.
   */
  addedAt?: number
}

/** A dragged text and what the person asks about it, kept until sent. */
export type Comment = {
  /** Unique within the session's list: one more than the highest id in it. */
  id: number
  /** The transcript row the quote was selected in. */
  requestId: string
  quote: string
  note: string
  addedAt: number
}

/** A selection held while the pane's Input takes its note; `quote` '' for none. */
export type Asking = { requestId: string; quote: string }

declare module 'claude-code' {
  interface PluginState {
    bookmarcs: {
      bookmarks: Shaped<Bookmark[]>
      /** The id of the bookmark the pane's keys act on; 0 for none yet. */
      cursor: number
      /**
       * The key of the element the pane's focus ring last landed on; '' for
       * the engine's own stops, or before any. Read again after a reload.
       */
      ring: string
      /** The palette the pane draws in: `light` only under a light theme. */
      scheme: 'dark' | 'light'
      /**
       * The time zone the pane reads times in, an IANA name or a `+hh:mm`
       * offset; '' for UTC while the machine's is not known.
       */
      zone: string
      /**
       * The text of the bookmark the view pane shows, as it was dragged; ''
       * before an expand mark opened one.
       */
      view: string
      /** The comments not yet sent, in the order added. */
      comments: Shaped<Comment[]>
      asking: Asking
    }
  }
}
