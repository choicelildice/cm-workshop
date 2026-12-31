/**
 * Which items the main bar can show at a given width. The bar gives way one
 * step at a time: the wordmark text first, then the project name shrinks,
 * then Kinds, Import, Share and Arrange move into More, in that order. The
 * core (the project name, Undo and Redo, New content type, Find, To Contentful
 * and the ?) never leaves.
 *
 * A pure function of measured natural widths, none of which depends on what
 * is hidden, so the result only ever grows as `available` shrinks and a
 * resize that re-runs it cannot oscillate.
 */
export const DROP_ORDER = ['kinds', 'import', 'share', 'arrange'] as const
export type Droppable = (typeof DROP_ORDER)[number]

export interface BarWidths {
  /** The bar's content box: its width less its own padding. */
  available: number
  /** The flex gap between the bar's items. */
  gap: number
  /** Each always-visible item other than the project name, with its margins. */
  core: number[]
  /** The wordmark text, with the gap that separates it from the logo mark. */
  wordmark: number
  /** The project name's width when nothing limits it. */
  project: number
  /** The narrowest the project name may shrink to. */
  projectMin: number
  items: Record<Droppable, number>
  /** The More button. */
  more: number
}

export interface BarFit {
  wordmark: boolean
  /** The width the project name may take; equals `project` until it must shrink. */
  projectMax: number
  /** In DROP_ORDER, so always a prefix of it. */
  hidden: Droppable[]
}

const STEPS = 2 + DROP_ORDER.length

export function fitBar(w: BarWidths): BarFit {
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  const shrunk = Math.min(w.project, w.projectMin)
  for (let step = 0; step <= STEPS; step++) {
    const hidden = DROP_ORDER.slice(0, Math.max(0, step - 2))
    const shown = DROP_ORDER.filter((id) => !hidden.includes(id))
    const wordmark = step < 1
    const project = step >= 2 ? shrunk : w.project
    const children = w.core.length + 1 + shown.length + (hidden.length ? 1 : 0)
    const total = sum(w.core) + project + sum(shown.map((id) => w.items[id]))
      + (hidden.length ? w.more : 0) + (wordmark ? w.wordmark : 0) + w.gap * (children - 1)
    if (total <= w.available || step === STEPS) {
      const slack = Math.max(0, w.available - total)
      return { wordmark, projectMax: step >= 2 ? Math.min(w.project, shrunk + slack) : w.project, hidden }
    }
  }
  throw new Error('unreachable: the last step always returns')
}
