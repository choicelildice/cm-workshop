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

- **Box-selected cards stay live.** After a box selection React Flow leaves
  a rectangle over the cards that takes every press, so double-click, hover
  icons and field drags stop working until the next click. Drop it when the
  box selection ends and remove the per-feature workarounds; group drag,
  Backspace and arrow-key nudge must keep working (today the rectangle holds
  the keyboard focus the nudge relies on).
- **Compare two types in the matrix.** Two selected types open the same
  matrix as three or more, and the pair view goes. Toolbar Compare is the
  only way in; Cmd-click-header compare goes with it.
- **Reorder fields by a grip.** A ⋮⋮ grip on each row reorders the field on
  pointer events, at any speed, with a live gap preview and Esc to cancel;
  a press-drag on the row body moves the card instead.
- **One click model.** A plain click anywhere on a card only selects it;
  Shift or Cmd/Ctrl adds. The → arrow on a reference row traces that field
  (Shift-click adds a second), and the incoming trace moves to the toolbar
  as "Referenced by". Tour copy and a one-time notice explain the change.
  Needs compare-two-in-matrix first.
- **Focus.** For boards too large to read as a whole: the selection is the
  picker (box, Shift-click or Find), then Focus in the toolbar fades
  everything else with the trace dimming. It is a view, not a highlight, so
  Esc and empty-canvas clicks leave it on; a banner ("Focused on 6 of 24
  types · Add selected · Show all") ends it. Faded cards stay selectable.
  Session-only, cleared on reload. Needs the one click model.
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

- Compare three or more content types at once: select them and the
  toolbar's Compare opens a matrix, one row per field and one column per
  type with the field's badge where the type has it, rows banded into "in
  all", "in some" and "in one only". Fields are grouped by the same name
  matching the pair view uses (exact, then fuzzy, marked ≈), a row whose
  members disagree on type, list or localization says so, and the headline
  calls out a type whose every field is in another, or types with the same
  fields. Exactly two types still open the pair view (Dec 2026)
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
  Select anything and a toolbar floats above it: Compare when exactly two
  content types are selected (the same panel Cmd-click opens), Set kind and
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
  everything that points AT it (Cmd/Ctrl-click still compares, double-click
  still renames). The opposite question from the existing field trace,
  which only ever shows what one field points TO. Mutually exclusive with
  outgoing trace and compare, same rule already used between those two
  (Oct 2026)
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

- **Thin the card header.** Header hover keeps only emoji and rename; Kind,
  Duplicate and Delete live in the toolbar, and Enter renames the selected
  card. Joe decides after living with the one click model.
- **A selected card shows its own arrows.** The proposal's Alternative B:
  a single selected card draws its incoming and outgoing arrows on top and
  tints its neighbours, with no mode to clear. Needs a check on a dense
  board for noise before it is built.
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
