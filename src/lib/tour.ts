const SEEN_KEY = 'cm-workshop-tour-seen'

export interface TourStep {
  /** `data-tour` value of the element to spotlight. Omit for a centred card. */
  target?: string
  title: string
  body: string
  /** Where the card sits relative to the target. */
  placement?: 'bottom' | 'top' | 'left' | 'right'
}

/**
 * The tour covers the interactions that aren't discoverable by looking:
 * click-to-place, drag-to-reorder, double-click-to-edit. It deliberately
 * doesn't narrate buttons that explain themselves.
 */
export const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to CM Workshop',
    body:
      'Sketch a Contentful content model on a canvas, then push it straight into a space. ' +
      'This runs on a sample model so there is something real to look at \u2014 one is created ' +
      'if you don\u2019t have it. Takes about a minute, and you can leave at any time.',
  },
  {
    target: 'add-type',
    title: 'Start with a content type',
    body:
      'Type a name and press Add. The card then follows your cursor, so click where you want it. ' +
      'Escape cancels.',
    placement: 'bottom',
  },
  {
    target: 'find-type',
    title: 'Find a content type',
    body:
      'On a big model, jump straight to a card by name instead of scrolling around for it. ' +
      'Arrow keys move through the matches, Enter jumps.',
    placement: 'bottom',
  },
  {
    target: 'field-library',
    title: 'Drag fields onto a card',
    body:
      'These are the nine field types Contentful actually offers. Drag one onto a content type, ' +
      'name it inline, and mark it Required or Localized.',
    placement: 'right',
  },
  {
    target: 'canvas',
    title: 'Edit anything in place',
    body:
      'Drag a card anywhere to move it, or use a field’s ⋮⋮ grip to reorder the field. ' +
      'Double-click a name to rename it, or a field to change its type. ' +
      'Drag from a Reference field’s green dot to another card to draw a relationship, ' +
      'which becomes a real validation on export. Drag a box around several cards to move ' +
      'or delete them together; Shift- or \u2318-click adds one more. Scroll to move around the ' +
      'board, pinch or \u2318-scroll to zoom.',
    placement: 'top',
  },
  {
    target: 'canvas',
    title: 'Follow the references',
    body:
      'Click \u2192 on a Reference field to light up where it points and fade everything else. ' +
      'Shift-click another \u2192 to compare them: anything both reference is called out, ' +
      'which is how you spot types doing overlapping jobs. Select a card and choose Referenced by ' +
      'to flip the question: what references this type, not what it references. Select two or more ' +
      'types and choose Compare to line up their fields; while comparing, \u2318- or Shift-click ' +
      'another type to add it.',
    placement: 'top',
  },
  {
    target: 'arrange',
    title: 'Arrange untangles it',
    body:
      '“By reference” lays the model out left to right: types nothing references on the ' +
      'left, flowing to types that reference nothing. Circular references are drawn dashed and ' +
      'listed, and types with no references either way are grouped below. “By kind” clusters ' +
      'cards by Topic / Assembly / Config instead, if you’d rather see the model by role.',
    placement: 'bottom',
  },
  {
    target: 'sticky',
    title: 'Capture open questions',
    body:
      'Drag a sticky note from here onto the board for anything you haven’t decided yet. ' +
      'Double-click to type, drag a corner to resize. They show up in a PNG export but are ' +
      'ignored by Contentful.',
    placement: 'right',
  },
  {
    target: 'kinds',
    title: 'Colour-code by kind',
    body:
      'Tag each card as Topic, Assembly, or Config to colour its header. Rename or recolour ' +
      'these to match your team’s vocabulary.',
    placement: 'bottom',
  },
  {
    target: 'import',
    title: 'Import an existing model',
    body:
      'Pull content types from a space onto the board, all of them or just the ones you pick. ' +
      'Read-only, so it never changes the space.',
    placement: 'bottom',
  },
  {
    target: 'share',
    title: 'Send it to someone',
    body:
      'Generate a share link to pack the whole model into a link, so anyone can open their own copy ' +
      'without an account — a snapshot, not a live board, so send a fresh link when the model ' +
      'changes. Export to PNG makes an image of the board instead, for a doc or a deck.',
    placement: 'bottom',
  },
  {
    target: 'export',
    title: 'Export when you’re ready',
    body:
      'Creates the content types over the CMA. You review the full plan first — ids, field ' +
      'types, link targets — and nothing is written until you confirm. Point it at a sandbox ' +
      'environment while you’re trying it out.',
    placement: 'bottom',
  },
  {
    title: 'A few things worth knowing',
    body:
      'Everything autosaves to this browser, and Cmd+Z undoes anything \u2014 including an Arrange. ' +
      'Use the project menu for separate boards; this sample is just another project, so rename it ' +
      'and build on it or delete it. Reopen this tour from the ? at the top right any time.',
  },
]

export function hasSeenTour(): boolean {
  if (typeof window === 'undefined') return true
  try {
    return localStorage.getItem(SEEN_KEY) === '1'
  } catch {
    // If storage is unavailable, don't nag on every load
    return true
  }
}

export function markTourSeen(): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(SEEN_KEY, '1')
  } catch {
    // ignore
  }
  // The tour already teaches what each notice announces, so the notices are
  // for people who learned the board before it, never for a fresh user.
  markNavHintSeen()
  markCardsHintSeen()
}

/**
 * One-time notice for boards that predate drag-to-select: a drag on empty
 * canvas used to pan, and now it selects. New users meet the gesture in the
 * tour instead, so this is only shown once the tour has already been seen.
 */
const NAV_HINT_KEY = 'cm-workshop-nav-hint-seen'

export function hasSeenNavHint(): boolean {
  try {
    return localStorage.getItem(NAV_HINT_KEY) === '1'
  } catch {
    return true
  }
}

export function markNavHintSeen(): void {
  try {
    localStorage.setItem(NAV_HINT_KEY, '1')
  } catch {
    // Unavailable: the hint shows again next time, which is harmless
  }
}

/**
 * One-time notice for people who learned cards before select-first: a click
 * on a header or a reference row used to start a trace, and a drag on a row
 * used to reorder it. Shown, like the navigation notice, only past the tour.
 */
const CARDS_HINT_KEY = 'cm-workshop-cards-hint-seen'

export function hasSeenCardsHint(): boolean {
  try {
    return localStorage.getItem(CARDS_HINT_KEY) === '1'
  } catch {
    return true
  }
}

export function markCardsHintSeen(): void {
  try {
    localStorage.setItem(CARDS_HINT_KEY, '1')
  } catch {
    // Unavailable: the hint shows again next time, which is harmless
  }
}
