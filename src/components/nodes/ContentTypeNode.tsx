'use client'

import { memo, useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import { NodeProps, Handle, Position, useUpdateNodeInternals } from '@xyflow/react'
import { Trash2, X, Copy, Clipboard, ArrowRight, Check, Palette, Pencil, Smile, GripVertical } from 'lucide-react'
import { ContentTypeNodeData, ContentField, FieldType } from '@/lib/types'
import {
  FIELD_TYPE_OPTIONS,
  COMMON_EMOJI,
  resolveTypeColors,
  resolveKindLabel,
  ICON_WEIGHT,
  ICON_SIZE,
} from '@/lib/field-types'
import { DRAG_TYPE, LibraryField } from '@/lib/field-library'
import { GRIP_DRAG_THRESHOLD, reorderTarget, liftedOffset, rowShift, reorderIndex } from '@/lib/field-reorder'
import TypeBadge from '@/components/TypeBadge'

interface PendingField { type: FieldType; isArray: boolean; name: string; required: boolean; localized: boolean }

/** The grip's pointer handlers, one set per card, shared by its rows. */
interface GripHandlers {
  down: (e: React.PointerEvent, index: number, fieldId: string) => void
  move: (e: React.PointerEvent) => void
  up: (e: React.PointerEvent, cancelled: boolean) => void
}

function FieldRowInner({
  field,
  nodeId,
  index,
  onDelete,
  onCopy,
  grip,
  offset,
  lifted,
  cardSelected,
  onUpdate,
  onTrace,
  traceColor,
}: {
  field: ContentField
  nodeId: string
  index: number
  onDelete: (nodeId: string, fieldId: string) => void
  onCopy: (field: ContentField) => void
  grip: GripHandlers
  /** Vertical offset in card pixels while a field is being reordered. */
  offset: number
  /** True for the row being dragged by its grip. */
  lifted: boolean
  /** True while the card is selected: the grip then shows without a hover. */
  cardSelected: boolean
  onUpdate: (nodeId: string, fieldId: string, patch: Partial<Omit<ContentField, 'id'>>) => void
  onTrace: (nodeId: string, fieldId: string, additive: boolean) => void
  /** Trace colour when this field is selected, else undefined. */
  traceColor?: string
}) {
  const [hovered, setHovered] = useState(false)
  const [editing, setEditing] = useState(false)
  const [typeOpen, setTypeOpen] = useState(false)
  const [draft, setDraft] = useState(field.name)
  const editRef = useRef<HTMLInputElement>(null)
  const isLinkable = field.type === 'reference'

  // A click that moved is a card drag, not a trace
  const pressRef = useRef<{ x: number; y: number } | null>(null)

  function handleMouseDown(e: React.MouseEvent) {
    pressRef.current = { x: e.clientX, y: e.clientY }
  }

  function handleClick(e: React.MouseEvent) {
    // Only reference fields have arrows to trace
    if (!isLinkable) return
    // Row buttons, the connect handle and the editor manage their own clicks
    if ((e.target as HTMLElement).closest('button, input, [data-connect-zone], .react-flow__handle')) return

    const from = pressRef.current
    pressRef.current = null
    if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 4) return

    e.stopPropagation()
    // Cmd/Ctrl-click adds to the selection rather than replacing it
    onTrace(nodeId, field.id, e.metaKey || e.ctrlKey)
  }

  // The draft only matters while editing, so it is seeded when editing starts
  function beginEdit() {
    setDraft(field.name)
    setEditing(true)
  }

  useEffect(() => {
    if (editing) {
      editRef.current?.focus()
      editRef.current?.select()
    }
  }, [editing])

  function commitName() {
    const trimmed = draft.trim()
    // An empty name would leave the row unreadable, so revert instead
    if (!trimmed) { setDraft(field.name); return }
    if (trimmed !== field.name) onUpdate(nodeId, field.id, { name: trimmed })
  }

  function closeEditor() {
    commitName()
    setEditing(false)
    setTypeOpen(false)
  }

  // ── Editing view ───────────────────────────────────────────────────
  if (editing) {
    return (
      <div className="nodrag px-2 py-1.5 bg-blue-50 border-y border-blue-100 relative">
        <div className="flex items-center gap-1.5 mb-1.5">
          <button
            className="nodrag flex-shrink-0 inline-flex rounded"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); setTypeOpen((v) => !v) }}
            title="Change field type"
          >
            <TypeBadge type={field.type} isArray={field.isArray} size="small" title="Change field type" />
          </button>
          <input
            ref={editRef}
            className="nodrag flex-1 text-xs border border-blue-300 rounded px-1.5 py-0.5 outline-none focus:border-blue-500 bg-white min-w-0"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') closeEditor()
              if (e.key === 'Escape') { setDraft(field.name); setEditing(false); setTypeOpen(false) }
            }}
          />
        </div>

        {typeOpen && (
          <div
            className="nodrag nowheel absolute left-2 top-9 z-50 bg-white border border-gray-200 rounded-lg shadow-xl py-1 max-h-52 overflow-y-auto"
            style={{ width: 168 }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {FIELD_TYPE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-gray-50 transition-colors"
                onClick={() => { onUpdate(nodeId, field.id, { type: opt.value }); setTypeOpen(false) }}
              >
                <span
                  className="flex-shrink-0 inline-flex items-center justify-center rounded text-white"
                  style={{ backgroundColor: opt.color, width: 22, height: 20 }}
                >
                  <opt.Icon size={ICON_SIZE.tiny} weight={ICON_WEIGHT} />
                </span>
                <span className="flex-1 text-gray-800">{opt.label}</span>
                {opt.value === field.type && <Check size={11} className="text-blue-600 flex-shrink-0" />}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <label className="nodrag flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={field.required}
                onChange={(e) => onUpdate(nodeId, field.id, { required: e.target.checked })}
                className="nodrag w-3 h-3 accent-blue-600"
              />
              Required
            </label>
            <label
              className="nodrag flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none"
              title="Separate value per locale"
            >
              <input
                type="checkbox"
                checked={!!field.localized}
                onChange={(e) => onUpdate(nodeId, field.id, { localized: e.target.checked })}
                className="nodrag w-3 h-3 accent-blue-600"
              />
              Localized
            </label>
            <label
              className="nodrag flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none"
              title="A list of values"
            >
              <input
                type="checkbox"
                checked={field.isArray}
                onChange={(e) => onUpdate(nodeId, field.id, { isArray: e.target.checked })}
                className="nodrag w-3 h-3 accent-blue-600"
              />
              List
            </label>
          </div>
          <button
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); closeEditor() }}
            className="nodrag text-[11px] px-2 py-0.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors flex items-center gap-0.5"
          >
            <Check size={9} /> Done
          </button>
        </div>
      </div>
    )
  }

  return (
    <div
      className="relative flex items-center gap-2 pl-5 pr-2 py-1 group"
      data-field-row
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDoubleClick={(e) => { e.stopPropagation(); beginEdit() }}
      style={{
        backgroundColor: traceColor ? `${traceColor}14` : lifted ? 'white' : undefined,
        boxShadow: lifted
          ? '0 6px 16px rgba(0,0,0,.18)'
          : traceColor ? `inset 3px 0 0 ${traceColor}` : undefined,
        transform: offset ? `translateY(${offset}px)` : undefined,
        // The lifted row follows the pointer exactly; the others slide to open the gap
        transition: lifted ? undefined : 'transform 120ms ease',
        zIndex: lifted ? 5 : undefined,
        borderRadius: lifted ? 4 : undefined,
      }}
      title={
        isLinkable
          ? traceColor
            ? 'Click to stop tracing'
            : 'Click to trace \u2022 \u2318-click to compare with another'
          : undefined
      }
    >
      {/* The only part of a row that reorders it; the rest of the row moves
          the card. touch-action keeps a touch drag from scrolling the page.
          A touchscreen has no hover, so there the grip is always faintly
          shown, as it is on a selected card. */}
      <span
        data-grip
        className={`nodrag nopan nokey absolute left-0.5 top-0.5 bottom-0.5 w-4 flex items-center justify-center rounded text-gray-400 hover:text-gray-600 hover:bg-gray-100 ${hovered || lifted ? 'opacity-100' : cardSelected ? 'opacity-50' : 'opacity-0 [@media(pointer:coarse)]:opacity-60'}`}
        style={{ cursor: lifted ? 'grabbing' : 'grab', touchAction: 'none' }}
        title="Drag to reorder"
        onPointerDown={(e) => grip.down(e, index, field.id)}
        onPointerMove={grip.move}
        onPointerUp={(e) => grip.up(e, false)}
        onPointerCancel={(e) => grip.up(e, true)}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
      >
        <GripVertical size={11} />
      </span>
      <TypeBadge type={field.type} isArray={field.isArray} size="tiny" />
      <span className="text-xs text-gray-700 flex-1 truncate">{field.name}</span>
      {field.localized && (
        <span
          className="flex-shrink-0 text-[9px] font-bold text-white rounded px-1 leading-[14px]"
          style={{ backgroundColor: '#5A657C' }}
          title="Localized — separate value per locale"
        >
          i18n
        </span>
      )}
      {field.required && <span className="text-[10px] text-red-400 flex-shrink-0">*</span>}

      {hovered && (
        <span className="flex items-center gap-0.5 flex-shrink-0">
          <button
            className="nodrag nokey text-gray-400 hover:text-blue-500 transition-colors p-0.5"
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); beginEdit() }}
            title="Edit field"
          >
            <Pencil size={10} />
          </button>
          <button
            className="nodrag nokey text-gray-400 hover:text-blue-500 transition-colors p-0.5"
            onClick={() => onCopy(field)}
            title="Copy field"
          >
            <Copy size={10} />
          </button>
          <button
            className="nodrag nokey text-gray-400 hover:text-red-500 transition-colors p-0.5"
            onClick={() => onDelete(nodeId, field.id)}
            title="Remove field"
          >
            <X size={10} />
          </button>
        </span>
      )}

      {isLinkable && (
        <span
          data-connect-zone
          onDoubleClick={(e) => e.stopPropagation()}
          className="nodrag nokey flex-shrink-0 flex items-center gap-0.5"
          title="Drag to connect to another content type"
          style={{ cursor: 'crosshair' }}
        >
          <ArrowRight size={10} className="text-teal-500 opacity-60 group-hover:opacity-100" />
          <Handle
            type="source"
            position={Position.Right}
            id={`field-${field.id}`}
            style={{
              width: 10,
              height: 10,
              background: '#2eb67d',
              border: '2px solid white',
              right: -14,
              cursor: 'crosshair',
            }}
          />
        </span>
      )}
    </div>
  )
}

// Memoised so a card re-render (hover state on the header, a trace colour
// on one row) doesn't re-render every other row. The callbacks come from the
// node's data and are stable across renders, so the shallow compare holds.
const FieldRow = memo(FieldRowInner)

/**
 * The card's border and ring for whichever state wins, in priority order: the
 * jump highlight, the incoming-trace subject, a field
 * being dropped on it, a trace target (either direction), plain selection.
 */
function cardOutline(
  data: ContentTypeNodeData,
  dropTarget: boolean,
  selected: boolean | undefined
): { borderColor: string; boxShadow?: string } {
  if (data.isJumpTarget) return { borderColor: '#CC4500', boxShadow: '0 0 0 3px #CC450055' }
  if (data.isIncomingTraceSubject) {
    return { borderColor: '#1773eb', boxShadow: '0 0 0 2px #1773eb, 0 0 0 4px #1773eb33' }
  }
  if (dropTarget) return { borderColor: '#1773eb', boxShadow: '0 0 0 2px #1773eb55' }
  const trace = data.traceTargetColor ?? data.incomingTraceSourceColor
  if (trace) return { borderColor: trace, boxShadow: `0 0 0 3px ${trace}40` }
  // Lighter than the trace subject's solid ring: this is what a drag or
  // Backspace will act on, not a mode.
  if (selected) return { borderColor: '#1773eb', boxShadow: '0 0 0 2px #1773eb80' }
  return { borderColor: '#e5e7eb' }
}

function ContentTypeNode({ id, data: rawData, selected }: NodeProps) {
  const data = rawData as unknown as ContentTypeNodeData

  // React Flow caches each handle's measured position for performance and
  // only re-measures a node when told to. A field's handle keeps the same
  // id across a reorder (edges are keyed to the field, not its row index),
  // so the arrow's logical attachment is already correct — but without this,
  // its drawn position stays at the handle's old row until something else
  // happens to trigger a re-measure (e.g. resizing the window).
  //
  // Keyed on the ORDER of field ids, not the fields array's identity, and
  // skipped on mount. React Flow already measures every card once when it
  // mounts (through a single batched ResizeObserver), and adding or removing
  // a field changes the card's height, which that observer also catches. The
  // only case it misses is a pure reorder, which is what this is for.
  const updateNodeInternals = useUpdateNodeInternals()
  const fieldOrder = data.fields.map((f) => f.id).join(',')
  const isFirstRun = useRef(true)
  useEffect(() => {
    if (isFirstRun.current) { isFirstRun.current = false; return }
    updateNodeInternals(id)
  }, [id, fieldOrder, updateNodeInternals])

  // Reordering a field by its grip, on pointer events so it works the same
  // at any speed, zoom or input. The press is captured by the grip; it
  // becomes a drag past GRIP_DRAG_THRESHOLD, the other rows slide to show
  // the slot, and the release commits one reorder (one undo step). Esc or a
  // cancelled pointer puts everything back.
  const latestRef = useRef({ count: data.fields.length, onReorder: data.onReorderField })
  useLayoutEffect(() => { latestRef.current = { count: data.fields.length, onReorder: data.onReorderField } })
  const gripPressRef = useRef<{ fieldId: string; from: number; x0: number; y0: number; h: number; scale: number; started: boolean } | null>(null)
  const [reorder, setReorder] = useState<{ from: number; to: number; dy: number; h: number } | null>(null)
  const grip = useMemo<GripHandlers>(() => {
    const at = (e: React.PointerEvent) => {
      const p = gripPressRef.current
      if (!p) return null
      const dy = (e.clientY - p.y0) / p.scale
      const { count } = latestRef.current
      return { p, to: reorderTarget(p.from, dy, p.h, count), dy: liftedOffset(p.from, dy, p.h, count) }
    }
    return {
      down(e, index, fieldId) {
        if (e.button !== 0) return
        e.stopPropagation()
        e.preventDefault()
        const row = (e.currentTarget as HTMLElement).closest('[data-field-row]') as HTMLElement | null
        if (!row) return
        e.currentTarget.setPointerCapture(e.pointerId)
        // Rows are measured unscaled; the ratio to their screen height is the board's zoom
        const h = row.offsetHeight
        gripPressRef.current = { fieldId, from: index, x0: e.clientX, y0: e.clientY, h, scale: row.getBoundingClientRect().height / h || 1, started: false }
      },
      move(e) {
        const p = gripPressRef.current
        if (!p) return
        if (!p.started && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < GRIP_DRAG_THRESHOLD) return
        p.started = true
        const r = at(e)
        if (r) setReorder({ from: p.from, to: r.to, dy: r.dy, h: p.h })
      },
      up(e, cancelled) {
        const r = at(e)
        gripPressRef.current = null
        setReorder(null)
        if (!r || !r.p.started || cancelled) return
        const toIndex = reorderIndex(r.p.from, r.to)
        if (toIndex !== null) latestRef.current.onReorder(id, r.p.fieldId, toIndex)
      },
    }
  }, [id])
  const reordering = reorder !== null
  useEffect(() => {
    if (!reordering) return
    // Captured ahead of the board's own Esc, which would also clear traces
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      gripPressRef.current = null
      setReorder(null)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [reordering])

  const [headerHovered, setHeaderHovered] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [nameValue, setNameValue] = useState(data.label)
  const [dropTarget, setDropTarget] = useState(false)
  const [pending, setPending] = useState<PendingField | null>(null)
  const [colorOpen, setColorOpen] = useState(false)
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [emojiDraft, setEmojiDraft] = useState('')
  const kinds = data.kinds ?? []
  const { color: headerColor, text: headerText } = resolveTypeColors(data.kind, kinds)
  const kindLabel = resolveKindLabel(data.kind, kinds)

  // Widen the card so the title fits rather than truncating. Measured from a
  // hidden span rather than the real title, since glyph widths vary too much
  // for a per-character estimate to be reliable across names like "IIII" and
  // "WWWW" — but the real title is stretched to fill the header (flex-1), so
  // once it has grown wide, a shorter name no longer overflows it and
  // scrollWidth just reports the box's current (still-wide) size back. The
  // hidden span is never stretched, so its width always reflects the text
  // alone, in both directions.
  const measureRef = useRef<HTMLSpanElement>(null)
  const [titleWidth, setTitleWidth] = useState(0)
  useEffect(() => {
    const el = measureRef.current
    if (!el) return
    setTitleWidth(el.scrollWidth)
  }, [data.label, data.emoji, kindLabel])

  const MIN_CARD_W = 200
  const MAX_CARD_W = 420
  // Header chrome: padding, emoji, kind tag, and the hover buttons' space
  const HEADER_CHROME = 92
  const cardWidth = Math.min(
    MAX_CARD_W,
    Math.max(MIN_CARD_W, titleWidth + HEADER_CHROME)
  )
  const inputRef = useRef<HTMLInputElement>(null)
  const pendingInputRef = useRef<HTMLInputElement>(null)

  // Seeded when renaming starts; while not renaming the draft is unused
  function beginRename() {
    setNameValue(data.label)
    setRenaming(true)
  }
  useEffect(() => { if (renaming) inputRef.current?.focus() }, [renaming])
  useEffect(() => { if (pending) pendingInputRef.current?.focus() }, [pending])

  function commitRename() {
    const trimmed = nameValue.trim()
    if (trimmed && trimmed !== data.label) data.onRenameType(id, trimmed)
    else setNameValue(data.label)
    setRenaming(false)
  }

  function handleDragOver(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    setDropTarget(true)
  }

  function handleDragLeave(e: React.DragEvent) {
    if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as HTMLElement)) {
      setDropTarget(false)
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    setDropTarget(false)
    const raw = e.dataTransfer.getData(DRAG_TYPE)
    if (!raw) return
    const field = JSON.parse(raw) as LibraryField
    setPending({ type: field.type, isArray: field.isArray ?? false, name: '', required: false, localized: false })
  }

  function commitPending() {
    if (!pending) return
    const name = pending.name.trim()
    if (name) data.onDropField(id, { name, type: pending.type, required: pending.required, isArray: pending.isArray, localized: pending.localized })
    setPending(null)
  }

  return (
    <div
      className="rounded-lg overflow-visible shadow-md border bg-white transition-colors"
      style={{ width: cardWidth, ...cardOutline(data, dropTarget, selected) }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ width: 10, height: 10, background: '#1773eb', border: '2px solid white' }}
      />

      <div
        className="relative flex items-center px-2.5 py-1 cursor-pointer select-none rounded-t-lg"
        style={{ backgroundColor: headerColor, minHeight: 26 }}
        onMouseEnter={() => setHeaderHovered(true)}
        onMouseLeave={() => setHeaderHovered(false)}
        onDoubleClick={beginRename}
        onClick={(e) => {
          // A modifier click is a selection gesture, which React Flow handles
          // on the node wrapper, so it must not also start a trace here. A
          // plain click traces what references it — but
          // e.detail === 1 excludes the second click of a double-click (which
          // arrives as its own click event before the dblclick fires), so
          // renaming doesn't also kick off, cancel, then leave a trace running
          // from the same gesture.
          if (e.shiftKey || e.metaKey || e.ctrlKey) return
          if (e.detail === 1) data.onTraceIncoming(id)
        }}
        title={
          data.isIncomingTraceSubject
            ? 'Click to stop tracing references to this type'
            : 'Click to trace what references this type · ⇧-click to select'
        }
      >
        {data.emoji && (
          <button
            className="nodrag flex-shrink-0 mr-1 leading-none"
            style={{ fontSize: 13 }}
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); setEmojiOpen((v) => !v) }}
            title="Change emoji"
          >
            {data.emoji}
          </button>
        )}

        {/* Off-layout twin of the title, used only to measure the text's own
            width (see cardWidth above) — never stretched, so unlike the real
            title it reports a smaller width once the label shortens. */}
        <span
          ref={measureRef}
          className="font-bold text-xs whitespace-nowrap"
          style={{ position: 'absolute', visibility: 'hidden', pointerEvents: 'none', left: -9999 }}
        >
          {data.label}
        </span>

        {renaming ? (
          <input
            ref={inputRef}
            className="nodrag flex-1 font-bold bg-transparent border-b outline-none text-xs"
            style={{ color: headerText, borderColor: `${headerText}80` }}
            value={nameValue}
            onChange={(e) => setNameValue(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitRename()
              if (e.key === 'Escape') { setNameValue(data.label); setRenaming(false) }
            }}
          />
        ) : (
          <span
            className="flex-1 font-bold text-xs whitespace-nowrap overflow-hidden"
            style={{ color: headerText }}
          >
            {data.label}
          </span>
        )}

        {/* Kind label — colour alone shouldn't be the only signal */}
        {kindLabel && !renaming && !headerHovered && !colorOpen && (
          <span
            className="flex-shrink-0 text-[8px] font-bold uppercase tracking-wider opacity-70"
            style={{ color: headerText }}
          >
            {kindLabel}
          </span>
        )}

        {(headerHovered || colorOpen || emojiOpen) && !renaming && (
          <>
            {!data.emoji && (
              <button
                className="nodrag ml-1 transition-opacity opacity-60 hover:opacity-100"
                style={{ color: headerText }}
                onMouseDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => { e.stopPropagation(); setEmojiOpen((v) => !v) }}
                title="Add emoji"
              >
                <Smile size={12} />
              </button>
            )}
            <button
              className="nodrag ml-1 transition-opacity opacity-60 hover:opacity-100"
              style={{ color: headerText }}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); beginRename() }}
              title="Rename content type"
            >
              <Pencil size={12} />
            </button>
            <button
              className="nodrag ml-1 transition-opacity opacity-60 hover:opacity-100"
              style={{ color: headerText }}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); setColorOpen((v) => !v) }}
              title="Set type kind"
            >
              <Palette size={12} />
            </button>
            <button
              className="nodrag ml-1 transition-opacity opacity-60 hover:opacity-100"
              style={{ color: headerText }}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); data.onDuplicateType(id) }}
              title="Duplicate content type"
            >
              <Copy size={12} />
            </button>
            <button
              className="nodrag ml-1 transition-opacity opacity-60 hover:opacity-100"
              style={{ color: headerText }}
              onMouseDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); data.onDeleteType(id) }}
              title="Delete content type"
            >
              <Trash2 size={12} />
            </button>
          </>
        )}

        {colorOpen && (
          <div
            className="nodrag absolute top-full right-0 mt-1 z-50 bg-white border border-gray-200 rounded-lg shadow-xl py-1"
            style={{ width: 132 }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {kinds.map((k) => (
              <button
                key={k.id}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-gray-50 transition-colors"
                onClick={() => { data.onSetTypeKind(id, k.id); setColorOpen(false) }}
              >
                <span
                  className="flex-shrink-0 rounded"
                  style={{ backgroundColor: k.color, width: 14, height: 14 }}
                />
                <span className="flex-1 text-gray-800">{k.label}</span>
                {data.kind === k.id && <Check size={11} className="text-blue-600 flex-shrink-0" />}
              </button>
            ))}
            <div className="border-t border-gray-100 mt-1 pt-1">
              <button
                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-gray-50 transition-colors"
                onClick={() => { data.onSetTypeKind(id, undefined); setColorOpen(false) }}
              >
                <span
                  className="flex-shrink-0 rounded border border-gray-200"
                  style={{ backgroundColor: '#0f1042', width: 14, height: 14 }}
                />
                <span className="flex-1 text-gray-500">None</span>
                {!data.kind && <Check size={11} className="text-blue-600 flex-shrink-0" />}
              </button>
            </div>
          </div>
        )}

        {emojiOpen && (
          <div
            className="nodrag absolute top-full right-0 mt-1 z-50 bg-white border border-gray-200 rounded-lg shadow-xl p-1.5"
            style={{ width: 196 }}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="grid grid-cols-8 gap-0.5">
              {COMMON_EMOJI.map((em) => (
                <button
                  key={em}
                  className="rounded hover:bg-gray-100 transition-colors leading-none"
                  style={{
                    fontSize: 14,
                    height: 22,
                    outline: em === data.emoji ? '2px solid #1773eb' : 'none',
                  }}
                  onClick={() => { data.onSetTypeEmoji(id, em); setEmojiOpen(false) }}
                >
                  {em}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 mt-1.5 pt-1.5 border-t border-gray-100">
              <input
                className="nodrag flex-1 min-w-0 border border-gray-200 rounded px-1.5 py-0.5 text-xs outline-none focus:border-blue-400"
                placeholder="Paste any emoji"
                value={emojiDraft}
                onChange={(e) => setEmojiDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const v = [...emojiDraft.trim()][0]
                    if (v) data.onSetTypeEmoji(id, v)
                    setEmojiDraft('')
                    setEmojiOpen(false)
                  }
                  if (e.key === 'Escape') { setEmojiDraft(''); setEmojiOpen(false) }
                }}
              />
              {data.emoji && (
                <button
                  className="flex-shrink-0 text-[11px] text-gray-400 hover:text-red-500 transition-colors px-1"
                  onClick={() => { data.onSetTypeEmoji(id, undefined); setEmojiOpen(false) }}
                  title="Remove emoji"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Fields */}
      <div className="divide-y divide-gray-50">
        {data.fields.length === 0 && (
          <p className="px-3 py-2 text-[11px] text-gray-400 italic">
            {dropTarget ? 'Drop to add field' : 'No fields yet'}
          </p>
        )}
        {data.fields.map((field: ContentField, i: number) => (
          <FieldRow
            key={field.id}
            field={field}
            nodeId={id}
            index={i}
            onDelete={data.onDeleteField}
            onCopy={data.onCopyField}
            grip={grip}
            lifted={reorder?.from === i}
            cardSelected={!!selected}
            offset={!reorder ? 0 : reorder.from === i ? reorder.dy : rowShift(i, reorder.from, reorder.to, reorder.h)}
            onUpdate={data.onUpdateField}
            onTrace={data.onTraceField}
            traceColor={data.tracedFieldColors?.[field.id]}
          />
        ))}
        {pending && (
          <div className="px-2 py-1.5 bg-blue-50 border-t border-blue-100">
            <div className="flex items-center gap-1.5 mb-1.5">
              <TypeBadge type={pending.type} isArray={pending.isArray} size="small" />
              <input
                ref={pendingInputRef}
                type="text"
                placeholder="Field name"
                value={pending.name}
                onChange={(e) => setPending((p) => p ? { ...p, name: e.target.value } : null)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitPending()
                  if (e.key === 'Escape') setPending(null)
                }}
                className="nodrag flex-1 text-xs border border-blue-300 rounded px-1.5 py-0.5 outline-none focus:border-blue-500 bg-white min-w-0"
              />
            </div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <label className="nodrag flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={pending.required}
                    onChange={(e) => setPending((p) => p ? { ...p, required: e.target.checked } : null)}
                    className="nodrag w-3 h-3 accent-blue-600"
                  />
                  Required
                </label>
                <label
                  className="nodrag flex items-center gap-1 text-[11px] text-gray-600 cursor-pointer select-none"
                  title="Separate value per locale"
                >
                  <input
                    type="checkbox"
                    checked={pending.localized}
                    onChange={(e) => setPending((p) => p ? { ...p, localized: e.target.checked } : null)}
                    className="nodrag w-3 h-3 accent-blue-600"
                  />
                  Localized
                </label>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); commitPending() }}
                  className="nodrag text-[11px] px-2 py-0.5 bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors flex items-center gap-0.5"
                >
                  <Check size={9} /> Add
                </button>
                <button
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); setPending(null) }}
                  className="nodrag text-[11px] text-gray-400 hover:text-gray-600 transition-colors p-0.5"
                >
                  <X size={11} />
                </button>
              </div>
            </div>
          </div>
        )}
        {dropTarget && data.fields.length > 0 && !pending && (
          <div className="px-3 py-1.5 text-[11px] text-blue-500 italic bg-blue-50">Drop to add field</div>
        )}
      </div>

      {/* Footer */}
      <div className="border-t border-gray-100 flex">
        <button
          className="nodrag flex-1 text-left px-2.5 py-1 text-[11px] text-blue-600 hover:bg-blue-50 transition-colors font-medium"
          onClick={() => data.onAddField(id)}
        >
          + Add Field
        </button>
        {data.hasClipboard && (
          <button
            className="nodrag px-2 py-1 text-[11px] text-teal-600 hover:bg-teal-50 transition-colors border-l border-gray-100 flex items-center gap-1"
            onClick={() => data.onPasteField(id)}
            title="Paste copied field"
          >
            <Clipboard size={11} />
            Paste
          </button>
        )}
      </div>
    </div>
  )
}

// React Flow re-renders a node wrapper whenever its slice of the store
// changes; memo keeps that from reaching this card unless its own props
// (data, position, selection) actually changed.
export default memo(ContentTypeNode)
