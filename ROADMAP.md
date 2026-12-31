# Roadmap

Working notes on where CM Workshop is headed. Not a commitment or a
schedule — a shared place to point at instead of re-deriving "what's next"
from scratch each time. Within Now and Later, items are in priority
order, top first. Update it as priorities shift; delete a line outright
rather than letting it go stale.

## Now

Card interactions follow the UX Designer's "select first, then act" model
(Joe approved, Dec 2026; proposal in `cm-workshop-design/card-interactions`):
a click on a card selects it, a press-drag moves it, and every other action
sits on the selection toolbar or on a small visible control.

- **Focus.** For boards too large to read as a whole: the selection is the
  picker (box, Shift-click or Find), then Focus in the toolbar fades
  everything else with the trace dimming. It is a view, not a highlight, so
  Esc and empty-canvas clicks leave it on; a banner ("Focused on 6 of 24
  types · Add selected · Show all") ends it. Faded cards stay selectable,
  and a Cmd- or Shift-click on one joins it to the focus, as it adds a
  column to an open comparison (`cm-workshop-design/selection-views`).
  Session-only, cleared on reload.
- **Field validation beyond the three checkboxes.** Today a field only
  carries required / array / localized. Contentful's CMA supports far more
  (regex pattern, size/range limits, enum lists, unique, asset constraints,
  rich-text mark restrictions) and none of it is exposed. Scoping down to
  regex + min/max range first — the two most likely to get used while
  sketching structure rather than administering a live space. Reference-type
  restriction already exists, just implicitly (derived from which cards an
  arrow points at); worth clarifying with Aubrie whether that already covers
  "how many references can it have" or whether she means a hard count limit
  on an array of references.

## Recently shipped

- Undo and redo buttons in the main bar, right of the project name, pinned
  at every width. They share Cmd-Z's history, fade when there is nothing to
  undo or redo or the sew dialog is open, start empty on each board, and
  name their shortcut for the platform (Dec 2026)
- Fixed: Cmd- or Ctrl-Z, and Shift with it, no longer undo or redo the
  board behind an open dialog (export, import, share, kinds, or any other)
  when no field in it is focused (Dec 2026)
- Edit kinds… at the foot of the selection toolbar's Kind menu opens the
  Kinds settings, so a kind can be renamed, recoloured, added or removed
  from where kinds are set (Dec 2026)
- The tour follows the bar: a step whose item has moved into More at the
  current width spotlights More and says "(in More at this width)", and a
  resize mid-tour moves the spotlight with the item (Dec 2026)
- The main bar fits every common window instead of collapsing into a ☰
  under 1760px. It measures itself and gives way one item at a time: the
  wordmark text, then the project name shrinks, then Kinds, Import, Share
  and Arrange move into a labelled More menu, in that order. New content
  type, Find, To Contentful, the project name and the ? never leave (Dec 2026)
- The main bar is calmer: Clear board… moved into the Project menu next to
  Delete project, still with its own confirm and still undone by ⌘Z, and
  Help is now a ? at the right edge. The wordmark is smaller, and its text
  hides on windows narrower than 1440px (Dec 2026)
- Add to a comparison while it is open: Cmd- or Shift-click another content
  type and it joins as a column on the right, selected; "Add selected" in
  the matrix adds a box-selected batch, a × takes a column out from three
  up, and each compared card shows its column number. A click that only
  selects, or a box selection, leaves the columns alone, and an add that
  would pass the 500-field limit is refused with a notice. A click on
  empty canvas no longer closes the matrix; Esc or Close does, and Clear
  is now Close (Dec 2026)
- One click model: a click anywhere on a card selects it, whatever the
  field, and Shift, Cmd or Ctrl adds or removes it; a click on one card of
  a selection narrows to it. Tracing a field is the → on its row
  (Shift-click another → to compare), what references a type is
  "Referenced by" in the toolbar, and a header click no longer dims the
  board. The connect dot takes a press 3px outside it. The tour says so,
  and anyone past it sees a one-time notice (Dec 2026)
- Reorder fields by the grip: hover a field and drag the ⋮⋮ at its left
  edge. It works the same slow or fast, at any zoom and with touch; the
  other fields slide apart to show where it will land, Esc cancels, and
  one drop is one undo step. A press-drag anywhere else on a field now
  moves the card, like the rest of the card does (Dec 2026)
- Compare two or more content types at once: select them and the
  toolbar's Compare opens a matrix, one row per field and one column per
  type with the field's badge where the type has it, rows banded into "in
  all", "in some" and "in one only" ("in both" and "in one only" for two,
  with a headline counting each side). Fields are grouped by name (exact,
  then fuzzy, marked ≈), a row whose members disagree on type, list,
  localization or required says so, and the headline calls out a type
  whose every field is in another, or types with the same fields. Toolbar
  Compare is the only way in: the separate two-type view and Cmd-click on
  a header to compare are gone (Dec 2026)
- Fixed: a box-drag no longer highlights the selection toolbar's labels,
  or any other text on or beside the board, as selected text, and a
  double-click on a toolbar button no longer zooms the board. Text in a
  sticky, a card being edited or the comparison matrix still selects as
  before (Dec 2026)
- Fixed: cards picked up with a box selection stay live. Double-click,
  hover icons and field drags work on them straight away instead of after
  the next click; dragging one still moves them all, Backspace deletes them
  all, and arrow keys nudge them all (Dec 2026)
- Resize images on the canvas: select an image and drag either side handle.
  The picture keeps its aspect ratio, so the height follows; widths run from
  160 to 1600px. Handles only exist on a selected card, so box-select and
  group drag are untouched. The width is one optional field on the image
  node and height is never stored, so boards saved earlier load at the old
  320px; sewn images are ordinary images and resize too, and a resized piece
  comes back at its width when unsewn; PNG export renders what you see
  (Dec 2026)
- Unsew a sewn image, from the image card or the selection toolbar: the
  original screenshots come back where they were, selected, and the sewn
  image goes, one undo step. A sewn image now records what it was made from
  (ids, positions, overlaps) in one optional field, and image-blob cleanup
  keeps those originals for as long as the sewn image exists, in every
  project, so unsewing works after a reload when undo no longer can.
  Storage roughly doubles for sewn images only; the same record is what a
  later "Edit seams" would reopen (Dec 2026)
- Sew images together: select two or more screenshots and the selection
  toolbar offers Sew. A dialog stacks them top to bottom in canvas order at a
  common width; drag any piece up (or nudge it with the arrow keys) to hide
  the strip it repeats from the one above, with the seam and overlap shown,
  then confirm. One image replaces the pieces where the top one sat, arrows
  into any piece move to it, and undo brings the pieces back with their
  pictures. Vertical only, no pixel-matching; the result is capped in size
  and falls back to JPEG when a PNG would be huge. Along the way: undo of a
  deleted image used to come back as an empty frame, because the picture was
  only ever copied from a live node and blob cleanup could have removed it;
  cleanup now keeps every image undo or redo can still reach, and a restored
  image reloads its blob (Dec 2026)
- Next.js 16.3.4 → 16.5.1 (GHSA-p3m5-59mp-jv5r, a CPU-exhaustion DoS against
  App Router apps with a Server Action, which the login page is). Share links
  too long for a URL fragment now store through the blob client's own
  authentication, token or OIDC, so the long-lived read-write token can be
  revoked without breaking them; Contentful space and environment ids are
  checked against the CMA resource-id rule before they become API paths
  (Dec 2026)
- Fixed: a share link opened while logged out did nothing. The login page
  kept the board in the URL fragment, but the redirect after a correct code
  landed on the bare root and dropped it, so the recipient saw their own
  board with no prompt and no error. The login page now parks the share in
  the tab (sessionStorage, never sent to the server) and the app offers it
  on arrival. Opening a link while already logged in was always fine
  (Dec 2026)
- Multi-select, and the board now moves the way Miro does. Drag on empty
  canvas to draw a box: every card, sticky or image it touches is selected
  (not only those wholly inside it), Shift-click adds or removes one, then
  drag them as a group or Backspace them in one go. Selected cards and
  images show a blue ring, so what a drag or delete will act on is visible
  — before, a dragged card was silently "selected" with no indication. To
  make room for that, panning moved off the left button: scroll moves the
  board, pinch or ⌘-scroll zooms, and Space+drag, right-drag or middle-drag
  pan freely for a mouse without a trackpad. Shift-drag still selects.
  Select anything and a toolbar floats above it: Compare when two or more
  content types are selected (it opens the comparison matrix), Set kind and
  Duplicate for any content types, Delete for anything; batch actions are
  one undo step. The header's hover icons stay for now; once the toolbar
  has been lived with, they can thin out to rename and emoji. Anyone who already took the tour sees a
  one-time notice about the change; new users meet it in the tour.
  Click-to-place and the pull from the field library are untouched
  (Dec 2026)
- Sticky and Upload Image moved out of the toolbar into the field library as
  a stack of notes and a photo frame you pull from, Miro-style: press, drag,
  the top note lifts and follows the pointer at board scale, landing where
  released (back over the panel puts it back); works with touch as well as a
  mouse. Built on the existing placement mode completing on release rather
  than HTML5 drag-and-drop, so Esc and the hint label work mid-pull; clicking
  still arms click-to-place. Arrange and Kinds stayed in the toolbar: neither
  is a placeable object (Oct 2026)
- Field library floats over the canvas's top-left corner instead of
  sitting in its own column, and stops at its own height instead of
  trailing an invisible dead zone down the screen; dropped its search box
  (nine always-visible items, nothing to filter) (Oct 2026)
- Save named Contentful space connections (label + space id + environment
  + token), picked from a dropdown in Import/Export instead of re-typing
  every time. Each project remembers which connection it last used.
  Entirely additive on top of the old single-credential keys, which still
  work unchanged for anyone who never opens the new picker (Oct 2026)

- Trace incoming references: a plain click on a card's header shows
  everything that points AT it (double-click still renames). The opposite
  question from the existing field trace, which only ever shows what one
  field points TO. Mutually exclusive with outgoing trace and compare, same
  rule already used between those two (Oct 2026)
- Fixed: sticky note text now shrinks almost all the way down to the
  note's minimum size, instead of getting stuck well before it (the
  font-size floor was reached before the note's own size floor); fixed:
  reordering a reference field now moves its connecting line with it
  (React Flow was never told to re-measure the handle's new position)
  (Oct 2026)
- Duplicate a content type from its header, next to rename/kind/delete —
  clean copy, no connections carried over (Oct 2026)
- Arrange is now a dropdown: "By reference" (the original left-to-right
  layout) or "By kind" (clusters cards by Topic / Assembly / Config, or
  whatever a board's kinds are renamed to) (Oct 2026)
- Content type cards shrink back down when a title is shortened, not just
  grow (Oct 2026)
- Toolbar collapses into a hamburger menu below ~1760px, instead of
  wrapping (and pushing into the canvas) or overflowing past the right
  edge. First shipped at Tailwind's xl (1280px) as a placeholder, then
  corrected to the real measured threshold — overflow was observed
  starting at 1753px live (Oct 2026)
- Search a content type by name from the toolbar, jump to it on the canvas
  with a brief highlight (Sept 2026)
- Export the board to a PNG image, moved under a Share dropdown alongside
  "Generate share link"; Miro export retired from the toolbar (Sept 2026)
- Share links for boards too large for a URL fragment fall back to private
  blob storage, fetched through a login-gated API route (Sept 2026)
- Reopening a share link offers to update the existing project instead of
  always creating a new one (Sept 2026)
- Confirm before deleting a content type that has fields or connections
  (Sept 2026)
- Structural comparison between two content types — shared vs. differing
  fields (Sept 2026)
- Per-audience access codes, session expiry, login throttling (Sept 2026)
- Sample project + guided intro tour, created on first run (Sept 2026)
- Undo/redo, sticky notes, drag-and-drop field editing, Contentful import/
  export, Miro export (earlier 2026)

## Later / under consideration

- **Most to least used content types** (Bill, SA). One entry count per type,
  fetched at import with the user's say-so, ranks types in a Model panel and
  in Find; before counts exist the ranking uses how many types reference
  each one. Entry-level analysis (distribution, orphaned entries, update
  history, scoring) stays with live audits over the Contentful MCP, not on
  the canvas. Plan, and where the line falls: `cm-workshop-design/usage-and-review`.
  The count needs Security first.
- **A ✓ Reviewed mark on content types** (Bill, SA). Separate from Kind,
  which keeps meaning what kind a type is (Joe's call). Set for one or many
  types from the selection toolbar, one undo step, and stored as an optional
  field so older boards load unchanged. A short review note and a JSON/CSV
  review log follow it (`cm-workshop-design/usage-and-review`).
- **Thin the card header.** Header hover keeps only emoji and rename; Kind,
  Duplicate and Delete live in the toolbar, and Enter renames the selected
  card. Joe decides after living with the one click model.
- **A selected card shows its own arrows.** The proposal's Alternative B:
  a single selected card draws its incoming and outgoing arrows on top and
  tints its neighbours, with no mode to clear. Needs a check on a dense
  board for noise before it is built.
- **Stop storing React Flow's `dragging` flag.** Every card that has been
  moved saves `dragging: false`, a runtime key; harmless, since false means
  not dragging. Stripping it in `serializeNodes` alone would make every
  existing board fail `checkLoadIntegrity` on its next load and pause
  saving. The fix strips it on save, adds the matching normalisation in
  load-integrity, and has a unit test that loads an old board carrying the
  flag after the strip.
- **Clamp stored image widths on load.** A resized image stores its width;
  React Flow sizes the node frame from it as well as the card, so a value
  outside 160..1600 (a hand-edited export, a future import shape) would size
  the node off-board. Clamping it in the card alone was tried and backed
  out, since the frame and hit area would stay at the stored size. The fix
  is a clamp in the load path with a matching load-integrity normalisation
  and test. Not reachable from the app today, which is why it waits.
- **Unsew puts arrows back on the piece they pointed at.** Sewing moves an
  arrow into any piece onto the sewn image; unsewing today lands it on the
  top piece even if it pointed at a middle one, because the record stores
  no edge targets. Decision: the sewn image's record gains an optional
  per-edge "piece it pointed at", written at sew time and read at unsew,
  so arrows return where they were. Old records without it keep today's
  behaviour.
- Outside-click handling on the remaining card-level popovers (field-type
  picker, color picker, emoji picker inside a content type card) — these
  don't yet close on an outside click at all, unlike the toolbar dropdowns.
- **Server-side board storage.** Raised while discussing per-audience access
  codes: multiple people editing the same board at once would need a real
  backend (auth, conflict resolution, migrating existing local boards) —
  a bigger, separate decision from anything above. Not started; no design
  yet.
- **Contentful Marketplace app.** Researched once, not pursued. Revisit if
  distribution beyond direct links becomes a priority.

## Explicitly not doing (for now)

- Real-time multiplayer editing — see server-side storage, above; a
  prerequisite, not a feature on its own.
- Full CMA validation parity (enum lists, asset file size/dimensions,
  rich-text allowed marks/node types) — deeper space-administration territory
  than a modeling-workshop tool needs today.
