'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
  useStoreApi,
  ViewportPortal,
  SelectionMode,
  getNodesBounds,
  getViewportForBounds,
  Connection,
  Node,
  NodeChange,
  Edge,
} from '@xyflow/react'
import { toPng } from 'html-to-image'
import { v4 as uuidv4 } from 'uuid'
import ContentTypeNode from './nodes/ContentTypeNode'
import ImageNode, { IMAGE_NODE_WIDTH } from './nodes/ImageNode'
import StickyNode from './nodes/StickyNode'
import AddFieldModal from './AddFieldModal'
import { isMac } from '@/lib/platform'
import { ContentField, ContentTypeNodeData, ImageNodeData, SewnPiece, StickyNodeData } from '@/lib/types'
import { migrateFieldType, type ContentTypeKind, type KindDef } from '@/lib/field-type-meta'
import { saveImage, loadImage, deleteImages, listImageIds } from '@/lib/image-store'
import { snapPosition, NO_GUIDES, type Guides } from '@/lib/snap'
import { layoutModel, layoutByKind, edgeKey, type LayoutEdge, type KindGroupNode } from '@/lib/layout'
import { TRACE_COLORS, SHARED_COLOR } from '@/lib/trace-colors'
import { compareManyOrRefuse, extendComparison, MAX_COMPARE_FIELDS, type TypeColumn } from '@/lib/compare-many'
import { leaveOut, join, viewFocus } from '@/lib/focus'
import CompareMatrix from '@/components/CompareMatrix'
import DeleteTypeConfirm, { type PendingDelete } from '@/components/DeleteTypeConfirm'
import SelectionToolbar from '@/components/SelectionToolbar'
import { nodesInBox } from '@/lib/box-select'
import SewDialog, { type SewPiece } from '@/components/SewDialog'
import { flattenSewnRecord } from '@/lib/sew'
import { type ToolDragKind } from '@/lib/field-library'
import { DEFAULT_STICKY_COLOR } from '@/lib/sticky-colors'
import { loadProjectData, saveProjectData, allImageNodeIds, type ProjectData } from '@/lib/projects'
import { releaseClaim } from '@/lib/load-claim'
import { checkLoadIntegrity } from '@/lib/load-integrity'

export interface SaveStatus {
  projectId: string
  status: 'ok' | 'load-mismatch' | 'write-failed'
  detail?: string
}

interface CanvasProps {
  /** Active project. Changing it flushes the old board and loads the new one. */
  projectId: string
  /** Configured content type kinds, passed into every CT node. */
  kinds: KindDef[]
  /**
   * Save status for a project. 'load-mismatch': the board did not load intact
   * (lib/load-integrity), saving is paused until reload and the stored copy is
   * left as it was. 'write-failed': storage refused a save (full or
   * unavailable), so the board on screen is newer than the stored copy. 'ok'
   * follows a clean load or a successful save and clears either.
   */
  onSaveStatus?: (status: SaveStatus) => void
  /** Opens the Kinds settings; offered at the foot of the toolbar's Set kind menu. */
  onEditKinds?: () => void
  /**
   * Whether undo and redo can act: history is not empty that way and the sew
   * dialog is closed. Called on mount and then only when either value flips,
   * so a drag does not report on every frame.
   */
  onHistoryChange?: (history: { canUndo: boolean; canRedo: boolean }) => void
  /** Where the Focus banner goes: under the save banner, top centre over the board. */
  bannerSlot?: HTMLElement | null
  onReady: (actions: {
    addContentType: (name: string) => void
    addImageNode: (file: File) => void
    addSticky: () => void
    /** Begin placing a sidebar board item that is being dragged with the button held. */
    pullTool: (kind: ToolDragKind, at: { x: number; y: number }) => void
    arrangeBoard: () => { cycles: string[][]; orphans: number }
    arrangeByKind: () => { groups: number; unassigned: number }
    clearBoard: () => void
    getExportData: () => { nodes: unknown[]; edges: unknown[] }
    exportImage: () => Promise<void>
    importContentTypes: (types: {
      cmaId: string
      name: string
      fields: { cmaId: string; name: string; type: string; required: boolean; isArray: boolean; localized?: boolean; linkTargets: string[] }[]
    }[]) => void
    listContentTypes: () => { id: string; label: string; fields: string[] }[]
    jumpToType: (nodeId: string) => void
    /** The same history as Cmd/Ctrl+Z and Shift+Cmd/Ctrl+Z. */
    undo: () => void
    redo: () => void
  }) => void
}

interface TraceSummary {
  fields: { label: string; fieldName: string; colorIndex: number; targetCount: number }[]
  /** Types reached by more than one traced field. */
  sharedLabels: string[]
}

interface IncomingTraceSummary {
  subjectLabel: string
  /** One entry per referencing field, which may repeat a source type. */
  sources: { label: string; fieldName: string }[]
}

type PlacementData =
  | { type: 'contentType'; name: string }
  | { type: 'image'; file: File; imageUrl: string }
  /**
   * An image pulled off the sidebar before any file exists: the ghost is an
   * empty frame, and releasing it opens the file picker with the drop spot
   * remembered (see handleToolFileChange).
   */
  | { type: 'imagePick' }
  | { type: 'sticky' }

/** Canvas-space size of a freshly placed sticky; the ghost scales this by zoom. */
const STICKY_SIZE = 200

/**
 * Held during a click, any of these adds the card to the selection or removes
 * it, as in Miro. Not Control on a Mac, where Ctrl-click is a right-click and
 * sends no click.
 */
const MULTI_SELECT_KEYS = isMac()
  ? ['Shift', 'Meta']
  : ['Shift', 'Meta', 'Control']
/** A click that adds to the selection, by the same keys React Flow tests for multi-select. */
const isAddClick = (e: React.MouseEvent) => e.shiftKey || e.metaKey || (e.ctrlKey && MULTI_SELECT_KEYS.includes('Control'))

/** React Flow's own chrome stays clickable while placing. */
const OVERLAY_SELECTOR = '.react-flow__controls, .react-flow__minimap, .react-flow__attribution'

function FlowControls({
  fitViewRef,
  jumpToRef,
  screenToFlowRef,
  getZoomRef,
  boxStartRef,
}: {
  fitViewRef: React.MutableRefObject<(() => void) | null>
  jumpToRef: React.MutableRefObject<((nodeId: string) => void) | null>
  screenToFlowRef: React.MutableRefObject<((pos: { x: number; y: number }) => { x: number; y: number }) | null>
  getZoomRef: React.MutableRefObject<(() => number) | null>
  boxStartRef: React.MutableRefObject<(() => { start: { x: number; y: number } } | null) | null>
}) {
  const { zoomIn, zoomOut, fitView, screenToFlowPosition, getZoom } = useReactFlow()
  const store = useStoreApi()

  useEffect(() => {
    fitViewRef.current = () => fitView({ padding: 0.2 })
    // Frames one node without changing the zoom on every other card, unlike
    // fitView on the whole board — this is "find this type," not "recompose
    // the view." A pixel string, not a bare number: fitView's padding reads a
    // bare number as a viewport-relative RATIO, which for one small card
    // would zoom out much further than intended (see exportImage for the
    // same trap). minZoom/maxZoom bound the result either way.
    jumpToRef.current = (nodeId) =>
      fitView({ nodes: [{ id: nodeId }], duration: 400, padding: '160px', minZoom: 0.5, maxZoom: 1.25 })
    screenToFlowRef.current = screenToFlowPosition
    getZoomRef.current = getZoom
    // Where the box selection in progress was pressed, in flow coordinates.
    // React Flow records it at pointerdown; onSelectionStart fires only once
    // the pointer has moved, so its event is already past the start.
    boxStartRef.current = () => {
      const r = store.getState().userSelectionRect
      if (!r) return null
      return { start: { x: r.startX, y: r.startY } }
    }
  }, [fitView, fitViewRef, jumpToRef, screenToFlowPosition, screenToFlowRef, getZoom, getZoomRef, store, boxStartRef])

  // The board never shows React Flow's nodes-selection rectangle: laid over
  // the cards after a box selection, it would take every press meant for
  // them. Selected cards still drag as a group, since React Flow moves every
  // selected node with the one dragged. The listener runs inside the store
  // update that raises the flag, so the rectangle never renders.
  useEffect(() => {
    if (store.getState().nodesSelectionActive) store.setState({ nodesSelectionActive: false })
    return store.subscribe((s) => {
      if (s.nodesSelectionActive) store.setState({ nodesSelectionActive: false })
    })
  }, [store])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const mod = e.metaKey || e.ctrlKey
      if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); zoomIn() }
      if (mod && e.key === '-') { e.preventDefault(); zoomOut() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [zoomIn, zoomOut])

  return null
}


/**
 * Estimated card size for layout, since a freshly created node has not been
 * measured yet. Mirrors ContentTypeNode: auto-width from the title between 200
 * and 420, header plus a row per field plus the footer.
 */
function estimateCardSize(label: string, fieldCount: number): { width: number; height: number } {
  const TITLE_CH = 7.2      // ~7px per char at the header's bold 12px
  const CHROME = 92         // padding, emoji slot, hover buttons
  const width = Math.min(420, Math.max(200, Math.round(label.length * TITLE_CH + CHROME)))
  const HEADER = 26
  const ROW = 26
  const FOOTER = 24
  const height = HEADER + Math.max(fieldCount, 1) * ROW + FOOTER
  return { width, height }
}

/**
 * The nodes a box takes, from the board's own geometry: measured size, else
 * stored, else the same estimate Arrange uses (see lib/box-select).
 */
function takenByBox(nodes: Node[], box: { x: number; y: number; width: number; height: number }): Set<string> {
  return new Set(nodesInBox(nodes.map((n) => {
    const d = n.type === 'contentType' ? (n.data as unknown as ContentTypeNodeData) : undefined
    const est = d ? estimateCardSize(d.label ?? '', d.fields?.length ?? 0) : undefined
    return {
      id: n.id, x: n.position.x, y: n.position.y,
      width: n.measured?.width ?? n.width ?? est?.width,
      height: n.measured?.height ?? n.height ?? est?.height,
    }
  }), box))
}

/**
 * Whether a dialog covers the board. Every dialog and the tour render a fixed,
 * full-screen root, so this holds for any of them without naming each one;
 * board keys stand down while it does.
 */
const dialogOpen = () => !!document.querySelector('.fixed.inset-0')

/** `edges` with every edge that touches one of `faded` drawn at 0.1. */
function fadeEdgesTouching(edges: Edge[], faded: Set<string>): Edge[] {
  return edges.map((e) => (faded.has(e.source) || faded.has(e.target) ? { ...e, style: { ...e.style, opacity: 0.1 } } : e))
}

const nodeTypes = {
  contentType: ContentTypeNode,
  image: ImageNode,
  sticky: StickyNode,
}

export default function Canvas({ projectId, kinds, onReady, onSaveStatus, onEditKinds, onHistoryChange, bannerSlot }: CanvasProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([])
  // Always-current nodes and edges, so handlers and the image effect can read
  // them without taking `nodes` as a dependency (which would re-run on every
  // drag frame). Written in a layout effect, not during render, and declared
  // before any hook captures them, which is what the React Compiler rules ask.
  const nodesRef = useRef<Node[]>([])
  // True from the start of a box selection to its release (see onSelectionStart)
  const boxActiveRef = useRef(false)
  const edgesRef = useRef<Edge[]>([])
  useLayoutEffect(() => { nodesRef.current = nodes })
  useLayoutEffect(() => { edgesRef.current = edges })
  const [addFieldTarget, setAddFieldTarget] = useState<string | null>(null)
  const [clipboard, setClipboard] = useState<ContentField | null>(null)
  // Culling is off while exportImage captures the board (see the prop below)
  const [exporting, setExporting] = useState(false)

  // What is being placed, or null when not in placement mode
  const [placement, setPlacement] = useState<PlacementData | null>(null)
  const isPlacing = placement !== null
  const [guides, setGuides] = useState<Guides>(NO_GUIDES)
  // Last snapped position during a drag, re-applied on release so the final
  // change from React Flow doesn't revert the node off the guide.
  const lastSnapRef = useRef<{ id: string; position: { x: number; y: number } } | null>(null)
  // True between the first drag frame and release, so a drag records one
  // history entry rather than one per animation frame.
  const draggingRef = useRef(false)
  // Same, for resize gestures.
  const resizingRef = useRef(false)
  // Image ids already written to IndexedDB. A node's imageUrl never changes
  // after creation, so each blob only ever needs to be stored once.
  const savedImagesRef = useRef<Set<string>>(new Set())
  // Undo/redo history. Declared up here because the image-blob effect below
  // reads the stacks to keep every blob history can still bring back.
  interface Snapshot { nodes: Node[]; edges: Edge[] }
  const undoStackRef = useRef<Snapshot[]>([])
  const redoStackRef = useRef<Snapshot[]>([])
  // How deep each stack is, for the bar's Undo and Redo buttons; the stacks
  // are refs, which render can't read. Kept in step by syncHistory after every
  // change to them. A board switch empties both stacks, so it zeroes this.
  const [historyDepth, setHistoryDepth] = useState({ undo: 0, redo: 0, projectId })
  if (historyDepth.projectId !== projectId) setHistoryDepth({ undo: 0, redo: 0, projectId })
  const syncHistory = useCallback(() => {
    const undo = undoStackRef.current.length, redo = redoStackRef.current.length
    setHistoryDepth((h) => (h.undo === undo && h.redo === redo ? h : { ...h, undo, redo }))
  }, [])
  // Zoom is captured alongside the position on each pointer move (rather
  // than read from the ref during render) so the ghost can be drawn at the
  // size the node will actually have on the board.
  const [ghostPos, setGhostPos] = useState<{ x: number; y: number; zoom: number } | null>(null)
  /**
   * True when placement was started by pulling an item off the sidebar with
   * the button held, in which case it completes on release rather than on
   * the next click. Both the effect below and the ghost's hint read it.
   */
  const [isPulling, setIsPulling] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const screenToFlowRef = useRef<((pos: { x: number; y: number }) => { x: number; y: number }) | null>(null)
  const getZoomRef = useRef<(() => number) | null>(null)
  const getBoxStartRef = useRef<(() => { start: { x: number; y: number } } | null) | null>(null)

  // A drag that starts on the board never selects page text, wherever it
  // ends: the toolbar, the matrix and the legend come after the board in the
  // page, so a selection anchored on it would run over their labels. Text
  // fields on cards and stickies keep their own selection.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const onSelectStart = (e: Event) => {
      const start = e.target instanceof Element ? e.target : (e.target as ChildNode | null)?.parentElement
      if (!start?.closest('.react-flow__pane')) return
      if (start.closest('input, textarea, [contenteditable]:not([contenteditable="false"])')) return
      e.preventDefault()
    }
    el.addEventListener('selectstart', onSelectStart)
    return () => el.removeEventListener('selectstart', onSelectStart)
  }, [])

  // pushHistory is defined further down (it needs serializeNodes), so handlers
  // above it call through this ref.
  const pushHistoryRef = useRef<() => void>(() => {})
  const mark = useCallback(() => pushHistoryRef.current(), [])
  // Arrow-key nudges, from the board or from a focused card, are one undo
  // step per burst: history is recorded on the first nudge, and a burst ends
  // after half a second without one.
  const nudgeTimerRef = useRef<number | null>(null)
  const recordNudge = useCallback(() => {
    if (nudgeTimerRef.current === null) pushHistoryRef.current()
    else window.clearTimeout(nudgeTimerRef.current)
    nudgeTimerRef.current = window.setTimeout(() => { nudgeTimerRef.current = null }, 500)
  }, [])
  useEffect(() => () => { if (nudgeTimerRef.current !== null) window.clearTimeout(nudgeTimerRef.current) }, [])

  const onConnect = useCallback(
    (connection: Connection) => {
      mark()
      return setEdges((eds) =>
        addEdge(
          { ...connection, animated: false, style: { stroke: '#0891B2', strokeWidth: 2 } },
          eds
        )
      )
    },
    [setEdges, mark]
  )

  const handleAddField = useCallback((nodeId: string) => {
    setAddFieldTarget(nodeId)
  }, [])

  /**
   * Reference fields being traced. Each gets its own colour so several can be
   * compared at once, which answers "do these two fields point at the same
   * types?" — the shared targets are the interesting part.
   */
  const [tracedFields, setTracedFields] = useState<{ nodeId: string; fieldId: string }[]>([])

  /**
   * Content types being compared, as the columns of the comparison matrix:
   * empty, or two or more from the selection toolbar's Compare. Declared
   * before handleTraceField below, since that handler clears this on use.
   */
  const [compareIds, setCompareIds] = useState<string[]>([])
  const clearCompare = useCallback(() => setCompareIds([]), [])

  // The matrix, derived from live node data so an edit to a card while the
  // panel is open shows at once, but only recomputed when the compared
  // columns' content changes: `nodes` changes on every drag frame, and the
  // grouping is not free. The columns travel as a JSON string so the memo's
  // key is also its input.
  const compareColumnsJson = compareIds.length >= 2
    ? JSON.stringify(
        compareIds.flatMap((id) => {
          const node = nodes.find((n) => n.id === id)
          if (!node || node.type !== 'contentType') return []
          const d = node.data as unknown as ContentTypeNodeData
          return [{ id, label: d.label, fields: d.fields }]
        })
      )
    : ''
  const compareMany = useMemo(() => {
    if (!compareColumnsJson) return null
    const columns = JSON.parse(compareColumnsJson) as TypeColumn[]
    return columns.length >= 2 ? compareManyOrRefuse(columns) : null
  }, [compareColumnsJson])
  // A comparison can outlive its matrix: a deleted card keeps its id so undo
  // brings its column back. Shown means the matrix or its too-large notice is
  // up; open means the matrix itself, which is what an add or a badge needs.
  const compareShown = compareMany !== null
  const compareOpen = compareMany !== null && !('tooLarge' in compareMany)

  // Focus: the content types left out of it (see lib/focus), faded until Show
  // all. A view, not a highlight: Esc and an empty-canvas click leave it on.
  // Session-only, held here and never in nodes, history or storage, and it
  // belongs to one board.
  const [focus, setFocus] = useState<{ outside: Set<string>; projectId: string } | null>(null)
  if (focus && focus.projectId !== projectId) setFocus(null)
  const focusTypes = useCallback((typeIds: string[]) => {
    const onBoard = nodesRef.current.filter((n) => n.type === 'contentType').map((n) => n.id)
    setFocus({ outside: leaveOut(onBoard, typeIds), projectId })
  }, [projectId])
  const addToFocus = useCallback((typeIds: string[]) => {
    setFocus((f) => (f ? { ...f, outside: join(f.outside, typeIds) } : f))
  }, [])
  const showAll = useCallback(() => setFocus(null), [])

  /**
   * The content type whose INCOMING references are being traced — the
   * opposite question from tracedFields, which is always one field's
   * OUTGOING arrows. Only one at a time: a type either has everything that
   * points at it highlighted, or it doesn't, so there's no second-colour
   * "compare two incoming sets" case the way outgoing tracing has.
   */
  const [incomingTraceId, setIncomingTraceId] = useState<string | null>(null)
  const clearIncomingTrace = useCallback(() => setIncomingTraceId(null), [])

  const handleTraceField = useCallback((nodeId: string, fieldId: string, additive: boolean) => {
    // Tracing, comparing, and incoming-tracing are different questions about
    // the board that share the same bottom-left panel slot, so starting one
    // clears the others.
    setCompareIds([])
    setIncomingTraceId(null)
    setTracedFields((prev) => {
      const at = prev.findIndex((f) => f.nodeId === nodeId && f.fieldId === fieldId)

      // Clicking a traced field always removes it, additive or not
      if (at !== -1) return prev.filter((_, i) => i !== at)
      // Plain click replaces the selection; Cmd/Ctrl-click adds to it
      if (!additive) return [{ nodeId, fieldId }]
      // Past TRACE_COLORS.length the colours stop being tellable apart and the
      // dimming stops meaning anything, so ignore further additions
      if (prev.length >= TRACE_COLORS.length) return prev
      return [...prev, { nodeId, fieldId }]
    })
  }, [])

  /** From the selection toolbar's Compare (see CompareMatrix). */
  const compareTypes = useCallback((typeIds: string[]) => {
    if (typeIds.length < 2) return
    setTracedFields([])
    setIncomingTraceId(null)
    setCompareIds(typeIds)
  }, [])

  const handleTraceIncoming = useCallback((nodeId: string) => {
    // See handleTraceField above re: shared panel slot.
    setTracedFields([])
    setCompareIds([])
    // Clicking the same card again turns it off, as with a field trace.
    setIncomingTraceId((prev) => (prev === nodeId ? null : nodeId))
  }, [])

  const handleDeleteField = useCallback(
    (nodeId: string, fieldId: string) => {
      mark()
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          const data = n.data as unknown as ContentTypeNodeData
          return { ...n, data: { ...data, fields: data.fields.filter((f) => f.id !== fieldId) } as unknown as Record<string, unknown> }
        })
      )
    },
    [setNodes, mark]
  )

  const handleRenameType = useCallback(
    (nodeId: string, newName: string) => {
      mark()
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          return { ...n, data: { ...n.data, label: newName } }
        })
      )
    },
    [setNodes, mark]
  )

  /** One history entry however many cards change kind. */
  const setKindForTypes = useCallback(
    (nodeIds: string[], kind?: ContentTypeKind) => {
      const ids = new Set(nodeIds)
      mark()
      setNodes((nds) =>
        nds.map((n) => {
          if (!ids.has(n.id)) return n
          return { ...n, data: { ...n.data, kind } }
        })
      )
    },
    [setNodes, mark]
  )

  const handleSetTypeKind = useCallback(
    (nodeId: string, kind?: ContentTypeKind) => setKindForTypes([nodeId], kind),
    [setKindForTypes]
  )

  const handleSetTypeEmoji = useCallback(
    (nodeId: string, emoji?: string) => {
      mark()
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          return { ...n, data: { ...n.data, emoji } }
        })
      )
    },
    [setNodes, mark]
  )

  /**
   * Prompt shown before deleting content type(s) that carry real work.
   * Populated just before showing, then consumed by confirm/cancel.
   */
  const [pendingDelete, setPendingDelete] = useState<{
    nodeIds: Set<string>
    edgeIds: Set<string>
    summary: PendingDelete
  } | null>(null)

  /** The actual removal, once a delete (confirmed or auto-approved) is decided. */
  const deleteNodesNow = useCallback(
    (nodeIds: Set<string>, edgeIds: Set<string> = new Set()) => {
      mark()
      setNodes((nds) => nds.filter((n) => !nodeIds.has(n.id)))
      setEdges((eds) =>
        eds.filter(
          (e) => !edgeIds.has(e.id) && !nodeIds.has(e.source) && !nodeIds.has(e.target)
        )
      )
    },
    [setNodes, setEdges, mark]
  )

  /**
   * Decides whether a batch of nodes needs confirmation before deleting, and
   * either deletes immediately (nothing of substance in it) or opens the
   * prompt. Both the header trash button and the keyboard shortcut go
   * through this, so "worth confirming" is decided in exactly one place.
   */
  const requestDelete = useCallback(
    (nodeIds: Set<string>, edgeIds: Set<string> = new Set()) => {
      const all = nodesRef.current
      const cts = all.filter((n) => nodeIds.has(n.id) && n.type === 'contentType')
      const others = [...nodeIds].length - cts.length

      const touchingEdges = new Set(edgeIds)
      for (const e of edgesRef.current) {
        if (nodeIds.has(e.source) || nodeIds.has(e.target)) touchingEdges.add(e.id)
      }

      const types = cts.map((n) => {
        const d = n.data as unknown as ContentTypeNodeData
        return { label: d.label, fieldCount: d.fields?.length ?? 0 }
      })
      const totalFields = types.reduce((n, t) => n + t.fieldCount, 0)

      // Nothing to lose: an empty, unconnected content type (or a batch of
      // only stickies/images) deletes immediately. A prompt on every delete
      // would just train people to click through it without reading.
      if (types.length === 0 || (totalFields === 0 && touchingEdges.size === 0)) {
        deleteNodesNow(nodeIds, touchingEdges)
        return
      }

      setPendingDelete({
        nodeIds,
        edgeIds: touchingEdges,
        summary: { types, edgeCount: touchingEdges.size, otherCount: others },
      })
    },
    [deleteNodesNow]
  )

  /**
   * Deletes whatever is selected, via requestDelete, which decides whether
   * this needs confirming (a content type carrying fields or connections) or
   * can go straight through (edges, stickies, images, an empty content type)
   * and calls mark() itself. Returns false when nothing was selected.
   */
  const deleteSelection = useCallback(() => {
    const nodeIds = new Set(nodesRef.current.filter((n) => n.selected).map((n) => n.id))
    const edgeIds = new Set(edgesRef.current.filter((ed) => ed.selected).map((ed) => ed.id))
    if (nodeIds.size === 0 && edgeIds.size === 0) return false
    requestDelete(nodeIds, edgeIds)
    return true
  }, [requestDelete])

  const confirmPendingDelete = useCallback(() => {
    if (!pendingDelete) return
    deleteNodesNow(pendingDelete.nodeIds, pendingDelete.edgeIds)
    setPendingDelete(null)
  }, [pendingDelete, deleteNodesNow])

  const cancelPendingDelete = useCallback(() => setPendingDelete(null), [])

  const handleDeleteType = useCallback(
    (nodeId: string) => requestDelete(new Set([nodeId])),
    [requestDelete]
  )

  const handleDeleteImage = useCallback(
    (nodeId: string) => {
      mark()
      setNodes((nds) => nds.filter((n) => n.id !== nodeId))
    },
    [setNodes, mark]
  )

  const handleStickyText = useCallback(
    (nodeId: string, text: string) => {
      mark()
      setNodes((nds) =>
        nds.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, text } } : n))
      )
    },
    [setNodes, mark]
  )

  const handleStickyColor = useCallback(
    (nodeId: string, color: string) => {
      mark()
      setNodes((nds) =>
        nds.map((n) => (n.id === nodeId ? { ...n, data: { ...n.data, color } } : n))
      )
    },
    [setNodes, mark]
  )

  const makeStickyData = useCallback(
    (text = '', color = DEFAULT_STICKY_COLOR): StickyNodeData => ({
      text,
      color,
      onChangeText: handleStickyText,
      onChangeColor: handleStickyColor,
      onDelete: handleDeleteImage,
    }),
    [handleStickyText, handleStickyColor, handleDeleteImage]
  )

  const handleDropField = useCallback(
    (nodeId: string, field: Omit<ContentField, 'id'>) => {
      mark()
      const newField: ContentField = { ...field, id: uuidv4() }
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          const data = n.data as unknown as ContentTypeNodeData
          return { ...n, data: { ...data, fields: [...data.fields, newField] } as unknown as Record<string, unknown> }
        })
      )
    },
    [setNodes, mark]
  )

  const handleCopyField = useCallback((field: ContentField) => {
    setClipboard({ ...field })
  }, [])

  const handlePasteField = useCallback(
    (nodeId: string) => {
      if (!clipboard) return
      mark()
      const newField: ContentField = { ...clipboard, id: uuidv4() }
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          const data = n.data as unknown as ContentTypeNodeData
          return { ...n, data: { ...data, fields: [...data.fields, newField] } as unknown as Record<string, unknown> }
        })
      )
    },
    [clipboard, setNodes, mark]
  )

  const handleFieldAdded = useCallback(
    (nodeId: string, field: Omit<ContentField, 'id'>) => {
      mark()
      const newField: ContentField = { ...field, id: uuidv4() }
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          const data = n.data as unknown as ContentTypeNodeData
          return { ...n, data: { ...data, fields: [...data.fields, newField] } as unknown as Record<string, unknown> }
        })
      )
    },
    [setNodes, mark]
  )

  // Patch one field in place. Takes a partial so a single checkbox toggle
  // doesn't have to restate the whole field.
  const handleUpdateField = useCallback(
    (nodeId: string, fieldId: string, patch: Partial<Omit<ContentField, 'id'>>) => {
      mark()
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          const data = n.data as unknown as ContentTypeNodeData
          return {
            ...n,
            data: {
              ...data,
              fields: data.fields.map((f) => (f.id === fieldId ? { ...f, ...patch } : f)),
            } as unknown as Record<string, unknown>,
          }
        })
      )
    },
    [setNodes, mark]
  )

  // Move a field to a new index within its own content type
  const handleReorderField = useCallback(
    (nodeId: string, fieldId: string, toIndex: number) => {
      mark()
      setNodes((nds) =>
        nds.map((n) => {
          if (n.id !== nodeId) return n
          const data = n.data as unknown as ContentTypeNodeData
          const from = data.fields.findIndex((f) => f.id === fieldId)
          if (from === -1) return n
          const next = [...data.fields]
          const [moved] = next.splice(from, 1)
          // toIndex is measured against the original array, so account for
          // the gap left by the removal when dropping further down the list.
          const target = Math.max(0, Math.min(from < toIndex ? toIndex - 1 : toIndex, next.length))
          if (target === from) return n
          next.splice(target, 0, moved)
          return { ...n, data: { ...data, fields: next } as unknown as Record<string, unknown> }
        })
      )
    },
    [setNodes, mark]
  )

  // makeContentTypeData (below) embeds handleDuplicateType in every card's
  // data, but handleDuplicateType itself needs to build new card data the
  // same way makeContentTypeData does — a direct cycle, where neither
  // useCallback could reference the other by name. Broken with a ref, same
  // pattern as pushHistoryRef elsewhere in this file: declared here with a
  // no-op, assigned its real value in a bare statement right after
  // makeContentTypeData is defined, read through the ref instead of closing
  // over makeContentTypeData directly.
  const makeContentTypeDataRef = useRef<
    (label: string, fields?: ContentField[], kind?: ContentTypeKind, emoji?: string) => ContentTypeNodeData
  >(() => { throw new Error('makeContentTypeData not ready yet') })

  /**
   * One history entry however many cards are copied. The copies take over the
   * selection, so a drag straight after moves the copies, not the originals.
   */
  const duplicateTypes = useCallback(
    (nodeIds: string[]) => {
      const all = nodesRef.current
      const wanted = new Set(nodeIds)
      const sources = all.filter((n) => wanted.has(n.id) && n.type === 'contentType')
      if (sources.length === 0) return
      mark()

      const taken = new Set(
        all.filter((n) => n.type === 'contentType').map((n) => (n.data as unknown as ContentTypeNodeData).label)
      )
      const copies: Node[] = sources.map((source) => {
        const d = source.data as unknown as ContentTypeNodeData
        let label = `${d.label} copy`
        let i = 2
        while (taken.has(label)) label = `${d.label} copy ${i++}`
        taken.add(label)

        const fields = d.fields.map((f) => ({ ...f, id: uuidv4() }))
        const data = makeContentTypeDataRef.current(label, fields, d.kind, d.emoji)
        // Offset so the copy is visibly a new card, not stacked exactly on top
        const position = { x: source.position.x + 40, y: source.position.y + 40 }
        return { id: uuidv4(), type: 'contentType', position, selected: true, data: data as unknown as Record<string, unknown> }
      })

      setNodes((nds) => [...nds.map((n) => (n.selected ? { ...n, selected: false } : n)), ...copies])
    },
    [setNodes, mark]
  )

  const handleDuplicateType = useCallback((nodeId: string) => duplicateTypes([nodeId]), [duplicateTypes])

  /**
   * Sewing screenshots into one image (see SewDialog). The pieces go in
   * top-to-bottom canvas order, so arranging them roughly first is how the
   * order is chosen. The dialog holds the nudging; confirmSew does the board.
   */
  const [sewing, setSewing] = useState<SewPiece[] | null>(null)
  const sewImages = useCallback((imageIds: string[]) => {
    const wanted = new Set(imageIds)
    const pieces = nodesRef.current
      .filter((n) => n.type === 'image' && wanted.has(n.id))
      .sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x)
      .map((n) => {
        const d = n.data as unknown as ImageNodeData
        return { id: n.id, label: d.label, imageUrl: d.imageUrl }
      })
    // A piece with no picture (its blob never loaded) is passed through: the
    // dialog says it could not be read, rather than a button that does nothing
    if (pieces.length >= 2) setSewing(pieces)
  }, [])

  /**
   * The reverse of sewing: the original screenshots come back where they were,
   * selected, and the sewn image goes. Their blobs are still in IndexedDB
   * because cleanup keeps every piece a sewn image records (see the image
   * effect and allImageNodeIds), so this works after a reload too, when undo
   * no longer can. Arrows into the sewn image move to the top piece. One undo
   * step.
   */
  // A short notice at the bottom of the board, for things that are not
  // errors but should not pass silently; clears itself.
  const [notice, setNotice] = useState<string | null>(null)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const showNotice = useCallback((text: string) => {
    setNotice(text)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(null), 6000)
  }, [])

  const unsewImage = useCallback(
    (nodeId: string) => {
      const sewn = nodesRef.current.find((n) => n.id === nodeId)
      const pieces = (sewn?.data as unknown as ImageNodeData | undefined)?.pieces
      if (!sewn || !pieces?.length) return
      Promise.all(pieces.map((p) => loadImage(p.id).catch(() => null))).then((urls) => {
        // The board may have moved on while the blobs loaded
        if (!nodesRef.current.some((n) => n.id === nodeId)) return
        const missing = urls.filter((u) => !u).length
        if (missing) {
          showNotice(`${missing} of the ${pieces.length} original screenshots could not be found; they come back as empty frames.`)
        }
        mark()
        const restored: Node[] = pieces.map((p, i) => {
          // Came out of IndexedDB, so it's already persisted
          if (urls[i]) savedImagesRef.current.add(p.id)
          const data: ImageNodeData = { imageUrl: urls[i] ?? '', label: p.label, onDelete: handleDeleteImage }
          return {
            id: p.id, type: 'image', position: { ...p.position }, selected: true,
            // A piece that had been resized comes back at that width
            ...(p.width ? { width: p.width } : {}),
            data: data as unknown as Record<string, unknown>,
          }
        })
        setNodes((nds) => [
          ...nds.filter((n) => n.id !== nodeId).map((n) => (n.selected ? { ...n, selected: false } : n)),
          ...restored,
        ])
        setEdges((eds) => eds.map((e) => (e.target === nodeId ? { ...e, target: pieces[0].id } : e)))
      })
    },
    [setNodes, setEdges, mark, handleDeleteImage, showNotice]
  )

  /**
   * One image replaces the pieces, sitting where the top piece was, and takes
   * over the selection. Arrows into any piece move to the new image. The new
   * image records what it was made from (ids, positions, overlaps), so it can
   * be unsewn; the pieces' blobs stay in IndexedDB for as long as that record
   * or the undo history refers to them (see the image effect).
   */
  const confirmSew = useCallback(
    (result: { dataUrl: string; overlaps: number[]; scales: number[] }) => {
      const pieces = sewing
      setSewing(null)
      if (!pieces) return
      const ids = new Set(pieces.map((p) => p.id))
      const originals = pieces.map((p) => nodesRef.current.find((n) => n.id === p.id))
      const top = originals[0]
      if (!top || originals.some((n) => !n)) return
      mark()
      const newId = uuidv4()
      // Flattened: an input that is itself a sewn image contributes its
      // original pieces, so unsewing always returns the true screenshots
      const record: SewnPiece[] = flattenSewnRecord(
        pieces.map((p, i) => {
          const node = originals[i]!
          return { id: p.id, label: p.label, position: node.position, width: node.width, pieces: (node.data as unknown as ImageNodeData).pieces }
        }),
        result.overlaps,
        result.scales
      )
      const data: ImageNodeData = {
        imageUrl: result.dataUrl,
        label: `Sewn from ${pieces.length} screenshots`,
        pieces: record,
        onDelete: handleDeleteImage,
        onUnsew: unsewImage,
      }
      setNodes((nds) => [
        ...nds.filter((n) => !ids.has(n.id)).map((n) => (n.selected ? { ...n, selected: false } : n)),
        { id: newId, type: 'image', position: { ...top.position }, selected: true, data: data as unknown as Record<string, unknown> },
      ])
      setEdges((eds) => {
        const seen = new Set<string>()
        const out: Edge[] = []
        for (const e of eds) {
          const target = ids.has(e.target) ? newId : e.target
          const key = `${e.source}|${e.sourceHandle ?? ''}|${target}`
          if (seen.has(key)) continue
          seen.add(key)
          out.push(target === e.target ? e : { ...e, target })
        }
        return out
      })
    },
    [sewing, setNodes, setEdges, mark, handleDeleteImage, unsewImage]
  )

  const makeContentTypeData = useCallback(
    (label: string, fields: ContentField[] = [], kind?: ContentTypeKind, emoji?: string): ContentTypeNodeData => ({
      label,
      fields,
      kind,
      emoji,
      kinds,
      hasClipboard: clipboard !== null,
      onAddField: handleAddField,
      onDeleteField: handleDeleteField,
      onCopyField: handleCopyField,
      onPasteField: handlePasteField,
      onDropField: handleDropField,
      onReorderField: handleReorderField,
      onUpdateField: handleUpdateField,
      onTraceField: handleTraceField,
      onRenameType: handleRenameType,
      onSetTypeKind: handleSetTypeKind,
      onSetTypeEmoji: handleSetTypeEmoji,
      onDeleteType: handleDeleteType,
      onDuplicateType: handleDuplicateType,
    }),
    [clipboard, kinds, handleAddField, handleDeleteField, handleCopyField, handlePasteField, handleDropField, handleReorderField, handleUpdateField, handleTraceField, handleRenameType, handleSetTypeKind, handleSetTypeEmoji, handleDeleteType, handleDuplicateType]
  )
  // Latest-value refs are written in a layout effect rather than during render
  // (the React Compiler rules forbid the latter); a layout effect still runs
  // before any passive effect or event handler reads them.
  useLayoutEffect(() => { makeContentTypeDataRef.current = makeContentTypeData })

  // Sync clipboard state to all existing CT nodes
  useEffect(() => {
    setNodes((nds) =>
      nds.map((n) => {
        if (n.type !== 'contentType') return n
        return { ...n, data: { ...n.data, hasClipboard: clipboard !== null, onCopyField: handleCopyField, onPasteField: handlePasteField, onDropField: handleDropField } }
      })
    )
  }, [clipboard, handleCopyField, handlePasteField, handleDropField, setNodes])

  // Push kind-config edits into existing nodes so renames and recolours show
  // up immediately rather than only on newly created cards.
  useEffect(() => {
    setNodes((nds) =>
      nds.map((n) => (n.type === 'contentType' ? { ...n, data: { ...n.data, kinds } } : n))
    )
  }, [kinds, setNodes])

  // Internal: actually create a CT node at a flow position
  const placeContentTypeAt = useCallback(
    (name: string, position: { x: number; y: number }) => {
      mark()
      const id = uuidv4()
      const data = makeContentTypeData(name)
      setNodes((nds) => [...nds, { id, type: 'contentType', position, data: data as unknown as Record<string, unknown> }])
    },
    [setNodes, makeContentTypeData, mark]
  )

  // Internal: actually create an image node at a flow position
  const placeImageAt = useCallback(
    (file: File, imageUrl: string, position: { x: number; y: number }) => {
      mark()
      const id = uuidv4()
      const data: ImageNodeData = { imageUrl, label: file.name, onDelete: handleDeleteImage }
      setNodes((nds) => [...nds, { id, type: 'image', position, data: data as unknown as Record<string, unknown> }])
    },
    [setNodes, handleDeleteImage, mark]
  )


  /**
   * Adds content types imported from a Contentful space.
   *
   * Laid out on a grid to the right of whatever is already on the board, so an
   * import never lands on top of existing work. Reference arrows are recreated
   * from each field's linkContentType validations.
   */
  const importContentTypes = useCallback(
    (types: {
      cmaId: string
      name: string
      fields: { cmaId: string; name: string; type: string; required: boolean; isArray: boolean; localized?: boolean; linkTargets: string[] }[]
    }[]) => {
      if (!types.length) return
      mark()

      // Placed clear of existing content, to the right of whatever is there
      const existing = nodesRef.current
      const startX = existing.length
        ? Math.max(...existing.map((n) => n.position.x + (n.measured?.width ?? 220))) + 160
        : 0
      const startY = existing.length ? Math.min(...existing.map((n) => n.position.y)) : 0

      // cmaId -> new node id, so edges can be wired after all nodes exist
      const idMap = new Map<string, string>()
      // cmaId -> field cmaId -> generated field id, for edge source handles
      const fieldMap = new Map<string, Map<string, string>>()

      const newNodes: Node[] = types.map((t) => {
        const nodeId = uuidv4()
        idMap.set(t.cmaId, nodeId)

        const fieldIds = new Map<string, string>()
        const fields: ContentField[] = t.fields.map((f) => {
          const fid = uuidv4()
          fieldIds.set(f.cmaId, fid)
          return {
            id: fid,
            name: f.name,
            type: migrateFieldType(f.type),
            required: f.required,
            isArray: f.isArray,
            localized: f.localized,
          }
        })
        fieldMap.set(t.cmaId, fieldIds)

        return {
          id: nodeId,
          type: 'contentType',
          // Overwritten by the layered layout below
          position: { x: 0, y: 0 },
          data: makeContentTypeData(t.name, fields) as unknown as Record<string, unknown>,
        }
      })

      // ── Layered layout ────────────────────────────────────────────────
      // Types nothing references on the left, flowing right to types that
      // reference nothing. Reference arrows become the graph edges.
      const layoutEdges: LayoutEdge[] = []
      for (const t of types) {
        const sourceId = idMap.get(t.cmaId)!
        for (const f of t.fields) {
          for (const target of f.linkTargets) {
            const targetId = idMap.get(target)
            if (targetId) layoutEdges.push({ source: sourceId, target: targetId })
          }
        }
      }

      const sizeById = new Map(
        types.map((t) => [idMap.get(t.cmaId)!, estimateCardSize(t.name, t.fields.length)])
      )
      const layout = layoutModel(
        newNodes.map((n) => ({ id: n.id, ...sizeById.get(n.id)! })),
        layoutEdges
      )

      for (const n of newNodes) {
        const at = layout.positions.get(n.id)
        if (at) n.position = { x: startX + at.x, y: startY + at.y }
      }

      const newEdges: Edge[] = []
      for (const t of types) {
        const sourceId = idMap.get(t.cmaId)!
        const fieldIds = fieldMap.get(t.cmaId)!
        for (const f of t.fields) {
          for (const target of f.linkTargets) {
            const targetId = idMap.get(target)
            if (!targetId) continue
            // A back edge closes a circular reference. Dashed rather than
            // coloured: a loop is usually intentional (Page <-> Section), so
            // it is information, not a warning.
            const isLoop = layout.backEdges.has(edgeKey(sourceId, targetId))
            newEdges.push({
              id: `e-${sourceId}-${fieldIds.get(f.cmaId)}-${targetId}`,
              source: sourceId,
              target: targetId,
              sourceHandle: `field-${fieldIds.get(f.cmaId)}`,
              animated: false,
              style: isLoop
                ? { stroke: '#0891B2', strokeWidth: 2, strokeDasharray: '6 4' }
                : { stroke: '#0891B2', strokeWidth: 2 },
            })
          }
        }
      }

      setNodes((nds) => [...nds, ...newNodes])
      setEdges((eds) => [...eds, ...newEdges])
      setTimeout(() => fitViewRef.current?.(), 60)
    },
    [setNodes, setEdges, makeContentTypeData, mark]
  )

  // Internal: actually create a sticky note at a flow position
  const placeStickyAt = useCallback(
    (position: { x: number; y: number }) => {
      mark()
      const id = uuidv4()
      setNodes((nds) => [
        ...nds,
        {
          id,
          type: 'sticky',
          position,
          // Explicit dimensions so the node has size before any resize. React
          // Flow resolves width as `node.width ?? initialWidth ?? style.width`,
          // and a sticky has no Handle or intrinsic content to measure, so
          // without these it mounts collapsed and appears to vanish.
          width: STICKY_SIZE,
          height: STICKY_SIZE,
          data: makeStickyData() as unknown as Record<string, unknown>,
        },
      ])
    },
    [setNodes, makeStickyData, mark]
  )

  const addSticky = useCallback(() => {
    setPlacement({ type: 'sticky' })
    setIsPulling(false)
    setGhostPos(null)
  }, [])

  /**
   * Pulling Sticky or Upload Image off the sidebar, Miro-style: the sidebar
   * calls this once the pointer has moved far enough with the button held,
   * the note (or an empty frame) follows the cursor at board scale, and
   * releasing over the canvas places it right there. Releasing anywhere else
   * (back over the sidebar, outside the window) cancels. Reuses the same
   * placement mode as click-to-arm, so Esc, the ghost, and panOnDrag all
   * behave identically; only the completing gesture differs.
   *
   * The ghost is seeded from `at`, the pointer position that crossed the pull
   * threshold, rather than left for the next pointermove. The placement
   * effect only subscribes to moves once this state has committed, and a
   * quick flick (one more move, then the release) could pass before then,
   * leaving the pull with no ghost and no hint until release.
   */
  const pullTool = useCallback((kind: ToolDragKind, at: { x: number; y: number }) => {
    setPlacement(kind === 'sticky' ? { type: 'sticky' } : { type: 'imagePick' })
    setIsPulling(true)
    const rect = containerRef.current?.getBoundingClientRect()
    setGhostPos(rect ? { x: at.x - rect.left, y: at.y - rect.top, zoom: getZoomRef.current?.() ?? 1 } : null)
  }, [])

  // Enter placement mode for a content type
  const addContentType = useCallback((name: string) => {
    setPlacement({ type: 'contentType', name })
    setIsPulling(false)
    setGhostPos(null)
  }, [])

  // Enter placement mode for an image (read file first)
  const addImageNode = useCallback((file: File) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const imageUrl = e.target?.result as string
      setPlacement({ type: 'image', file, imageUrl })
      setIsPulling(false)
      setGhostPos(null)
    }
    reader.readAsDataURL(file)
  }, [])

  /**
   * An image pulled off the sidebar has no file yet (there is nothing to
   * pull out of an icon), so releasing it opens the file picker and
   * remembers where to place whatever gets chosen.
   */
  const toolFileInputRef = useRef<HTMLInputElement>(null)
  const pendingImageDropRef = useRef<{ x: number; y: number } | null>(null)

  function handleToolFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    const pos = pendingImageDropRef.current
    pendingImageDropRef.current = null
    e.target.value = ''
    if (!file || !pos) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const imageUrl = ev.target?.result as string
      placeImageAt(file, imageUrl, pos)
    }
    reader.readAsDataURL(file)
  }

  // Pointer tracking + tap/click-to-place + escape during placement. Pointer
  // events rather than mouse events so a finger can pull a note off the
  // sidebar the same way a mouse does.
  useEffect(() => {
    if (!placement) return
    const p = placement

    function onPointerMove(e: PointerEvent) {
      // button is -1 on a move, so only the primary pointer is checked here
      if (!e.isPrimary || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      setGhostPos({ x: e.clientX - rect.left, y: e.clientY - rect.top, zoom: getZoomRef.current?.() ?? 1 })
    }

    function clearPlacement() {
      setPlacement(null)
      setIsPulling(false)
      setGhostPos(null)
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') clearPlacement()
    }

    /** Lands whatever is being placed at a screen point, or opens the picker for an image. */
    function placeAtScreen(p: PlacementData, client: { x: number; y: number }) {
      const pos = screenToFlowRef.current?.(client)
      if (!pos) return
      if (p.type === 'contentType') placeContentTypeAt(p.name, pos)
      else if (p.type === 'sticky') placeStickyAt(pos)
      else if (p.type === 'imagePick') {
        pendingImageDropRef.current = pos
        toolFileInputRef.current?.click()
      } else placeImageAt(p.file, p.imageUrl, pos)
    }

    // Hit-test by position, not e.target. A touch pointer is implicitly
    // captured by the sidebar row it landed on (and a mouse pointer is, once
    // the row calls setPointerCapture), so every event in the gesture
    // reports the row as its target wherever the pointer actually is. The
    // ghost has pointerEvents none, so it is never the hit; the sidebar panel
    // is the hit when released over it, which still reads as a cancel.
    function overBoard(e: PointerEvent) {
      const el = containerRef.current
      const hit = document.elementFromPoint(e.clientX, e.clientY)
      return !!(el && hit && el.contains(hit) && !hit.closest(OVERLAY_SELECTOR))
    }

    // A pull completes on release. Releasing anywhere but the board (back
    // over the sidebar, outside the window) cancels: the note goes back on
    // the stack.
    function onPointerUp(e: PointerEvent) {
      if (!isPulling || !e.isPrimary || e.button !== 0) return
      if (overBoard(e)) placeAtScreen(p, { x: e.clientX, y: e.clientY })
      clearPlacement()
    }

    // The browser took the pointer (e.g. an OS gesture): the note goes back
    // on the stack.
    function onPointerCancel(e: PointerEvent) {
      if (isPulling && e.isPrimary) clearPlacement()
    }

    // Placement completes on pointerdown in the capture phase rather than via
    // React Flow's onPaneClick. onPaneClick never fires when the click lands
    // on an existing node, and a click carrying a pixel of drift is treated
    // as a drag instead, which left the ghost stuck to the cursor. e.target
    // is fine here: the press lands directly on the pane, nothing has
    // captured it.
    function onPointerDownCapture(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0) return
      const el = containerRef.current
      const target = e.target as HTMLElement | null
      if (!el || !target || !el.contains(target)) return
      if (target.closest(OVERLAY_SELECTOR)) return
      // A pull is still holding the button; its release handler owns completion
      if (isPulling) return
      // Keep React Flow from starting a node drag or selection from this
      // press. preventDefault also suppresses the compat mousedown, so React
      // Flow never sees a press at all.
      e.preventDefault()
      e.stopPropagation()
      placeAtScreen(p, { x: e.clientX, y: e.clientY })
      clearPlacement()
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('pointerdown', onPointerDownCapture, true)
    window.addEventListener('pointerup', onPointerUp)
    window.addEventListener('pointercancel', onPointerCancel)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('pointerdown', onPointerDownCapture, true)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
    }
  }, [placement, isPulling, placeContentTypeAt, placeImageAt, placeStickyAt])


  /**
   * Re-lays out the content types already on the board, left to right by
   * reference depth. Sticky notes and images are left where they are: they are
   * annotations, not part of the graph.
   *
   * Returns what it found, so the caller can report circular references.
   */
  const arrangeBoard = useCallback((): { cycles: string[][]; orphans: number } => {
    const all = nodesRef.current
    const cts = all.filter((n) => n.type === 'contentType')
    if (cts.length === 0) return { cycles: [], orphans: 0 }

    mark()

    const labelOf = (id: string) =>
      (all.find((n) => n.id === id)?.data as unknown as ContentTypeNodeData | undefined)?.label ?? id

    // Prefer React Flow's measurement; fall back to an estimate for a card that
    // has not rendered yet.
    const sized = cts.map((n) => {
      const d = n.data as unknown as ContentTypeNodeData
      const est = estimateCardSize(d.label ?? '', d.fields?.length ?? 0)
      return {
        id: n.id,
        width: n.measured?.width ?? n.width ?? est.width,
        height: n.measured?.height ?? n.height ?? est.height,
      }
    })

    const ctIds = new Set(cts.map((n) => n.id))
    const layoutEdges: LayoutEdge[] = edgesRef.current
      .filter((e) => ctIds.has(e.source) && ctIds.has(e.target))
      .map((e) => ({ source: e.source, target: e.target }))

    const layout = layoutModel(sized, layoutEdges)

    // Anchor the result at the current top-left, so an arrange doesn't jump the
    // diagram to the origin
    const originX = Math.min(...cts.map((n) => n.position.x))
    const originY = Math.min(...cts.map((n) => n.position.y))

    setNodes((nds) =>
      nds.map((n) => {
        const at = layout.positions.get(n.id)
        return at ? { ...n, position: { x: originX + at.x, y: originY + at.y } } : n
      })
    )

    // Re-style edges so loops read as dashed here too
    setEdges((eds) =>
      eds.map((e) => {
        if (!ctIds.has(e.source) || !ctIds.has(e.target)) return e
        const isLoop = layout.backEdges.has(edgeKey(e.source, e.target))
        return {
          ...e,
          style: isLoop
            ? { stroke: '#0891B2', strokeWidth: 2, strokeDasharray: '6 4' }
            : { stroke: '#0891B2', strokeWidth: 2 },
        }
      })
    )

    setTimeout(() => fitViewRef.current?.(), 60)

    return {
      cycles: layout.cycles.map((path) => path.map(labelOf)),
      orphans: layout.orphanIds.length,
    }
  }, [setNodes, setEdges, mark])

  /**
   * Clusters cards by kind (Topic / Assembly / Config, or whatever a board's
   * kinds are renamed to) instead of by reference depth — "what role does
   * this play" rather than "what depends on what." A card with no kind set,
   * or a kind id that's since been removed from the config, lands in its own
   * group at the end rather than being silently skipped.
   */
  const arrangeByKind = useCallback((): { groups: number; unassigned: number } => {
    const all = nodesRef.current
    const cts = all.filter((n) => n.type === 'contentType')
    if (cts.length === 0) return { groups: 0, unassigned: 0 }

    mark()

    const sized: KindGroupNode[] = cts.map((n) => {
      const d = n.data as unknown as ContentTypeNodeData
      const est = estimateCardSize(d.label ?? '', d.fields?.length ?? 0)
      return {
        id: n.id,
        width: n.measured?.width ?? n.width ?? est.width,
        height: n.measured?.height ?? n.height ?? est.height,
        kind: d.kind,
      }
    })

    const layout = layoutByKind(sized, kinds.map((k) => k.id))

    const originX = Math.min(...cts.map((n) => n.position.x))
    const originY = Math.min(...cts.map((n) => n.position.y))

    setNodes((nds) =>
      nds.map((n) => {
        const at = layout.positions.get(n.id)
        return at ? { ...n, position: { x: originX + at.x, y: originY + at.y } } : n
      })
    )

    setTimeout(() => fitViewRef.current?.(), 60)

    return {
      groups: layout.groupOrder.length,
      unassigned: layout.groupOrder.includes(undefined)
        ? sized.filter((n) => !n.kind || !kinds.some((k) => k.id === n.kind)).length
        : 0,
    }
  }, [setNodes, mark, kinds])

  const getExportData = useCallback(() => {
    const exportNodes = nodes
      .filter((n) => n.type === 'contentType')
      .map((n) => {
        const d = n.data as unknown as ContentTypeNodeData
        return { id: n.id, position: n.position, data: { label: d.label, fields: d.fields, kind: d.kind, emoji: d.emoji } }
      })
    // sourceHandle identifies which field an arrow leaves from, which the
    // Contentful export needs to scope link validations to that field.
    const exportEdges = edges.map((e) => ({
      id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null,
    }))
    // Sticky notes and images are workshop scaffolding, not model, so the
    // Contentful export never sees them.
    return { nodes: exportNodes, edges: exportEdges }
  }, [nodes, edges])

  /**
   * Renders the board to a PNG and downloads it. Frames a viewport around
   * every node's real (measured) bounds rather than exporting whatever is
   * currently on screen, so the image is the whole board regardless of scroll
   * or zoom, and re-applies the live viewport transform afterwards so the
   * canvas the user sees is untouched.
   */
  const exportImage = useCallback(async () => {
    const current = nodesRef.current
    if (current.length === 0) throw new Error('This board is empty, so there is nothing to export.')

    const viewportEl = containerRef.current?.querySelector<HTMLElement>('.react-flow__viewport')
    if (!viewportEl) throw new Error('Could not find the board to export.')

    const bounds = getNodesBounds(current)
    const padding = 60
    const width = bounds.width + padding * 2
    const height = bounds.height + padding * 2
    // A bare number here means a RATIO of the viewport, not pixels — only a
    // string suffixed 'px' is read literally. Passing 60 instead of '60px'
    // was read as "60x the viewport as margin," collapsing the zoom to a
    // sliver and leaving the real content adrift in a mostly-blank image.
    const { x, y, zoom } = getViewportForBounds(bounds, width, height, 0.1, 2, `${padding}px`)

    // Mount the off-screen cards before capturing. Two frames: one for React
    // to commit the un-culled node list, one for the browser to lay it out.
    setExporting(true)
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    )

    const previousTransform = viewportEl.style.transform
    viewportEl.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`
    try {
      const dataUrl = await toPng(viewportEl, {
        width,
        height,
        backgroundColor: '#f9fafb',
        pixelRatio: 2,
      })
      const link = document.createElement('a')
      link.download = 'content-model.png'
      link.href = dataUrl
      link.click()
    } finally {
      viewportEl.style.transform = previousTransform
      setExporting(false)
    }
  }, [])

  // Empties the open project only. Images referenced by other projects are
  // left alone; the blob cleanup effect removes whatever is now unreferenced.
  // Set by clearBoard so the save that follows is allowed to write an empty
  // board. saveProjectData otherwise refuses to replace content with nothing.
  const clearIntentRef = useRef(false)

  const clearBoard = useCallback(() => {
    mark()
    clearIntentRef.current = true
    setNodes([])
    setEdges([])
  }, [setNodes, setEdges, mark])

  const listContentTypes = useCallback(() => {
    return nodes
      .filter((n) => n.type === 'contentType')
      .map((n) => {
        const d = n.data as unknown as ContentTypeNodeData
        return { id: n.id, label: d.label, fields: d.fields.map((f) => f.name) }
      })
  }, [nodes])

  // Briefly outlines a card after jumping to it from search, so landing on
  // the right one is obvious even on a dense board where fitView alone might
  // not draw the eye to it.
  const [jumpTargetId, setJumpTargetId] = useState<string | null>(null)
  const jumpHighlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const jumpToType = useCallback((nodeId: string) => {
    jumpToRef.current?.(nodeId)
    setJumpTargetId(nodeId)
    if (jumpHighlightTimerRef.current) clearTimeout(jumpHighlightTimerRef.current)
    jumpHighlightTimerRef.current = setTimeout(() => setJumpTargetId(null), 1500)
  }, [])

  useEffect(() => {
    return () => {
      if (jumpHighlightTimerRef.current) clearTimeout(jumpHighlightTimerRef.current)
    }
  }, [])

  // undo and redo are declared below this effect, so it hands over stable
  // wrappers that call the latest of each through historyActionsRef
  const historyActionsRef = useRef({ undo: () => {}, redo: () => {} })
  useEffect(() => {
    onReady({
      addContentType, addImageNode, addSticky, pullTool, arrangeBoard, arrangeByKind, clearBoard,
      getExportData, exportImage, importContentTypes, listContentTypes, jumpToType,
      undo: () => historyActionsRef.current.undo(),
      redo: () => historyActionsRef.current.redo(),
    })
  }, [
    onReady, addContentType, addImageNode, addSticky, pullTool, arrangeBoard, arrangeByKind, clearBoard,
    getExportData, exportImage, importContentTypes, listContentTypes, jumpToType,
  ])

  const restoredRef = useRef(false)
  /**
   * Set when the open project did not survive loading intact. Every path
   * that writes a board (debounced save, switch flush, tab-close flush)
   * checks it, so a lossy load can never overwrite the stored copy. Reset
   * at the start of each load; cleared only by loading cleanly.
   */
  const savePausedRef = useRef(false)
  // Synced in an effect, not during render, which is what the refs lint rule
  // asks for. The prop cannot simply sit in the effects' dependency lists on
  // this branch: the project-load effect's list is a line another open branch
  // rewrote, and this branch must stay independent of it to merge first.
  // Once both are in, collapse this into a plain dependency.
  const onSaveStatusRef = useRef(onSaveStatus)
  useEffect(() => {
    onSaveStatusRef.current = onSaveStatus
  }, [onSaveStatus])

  /**
   * Every board write goes through here so a failed one is never silent.
   * Storage being full is reported the same way a lossy load is: through the
   * host's banner, with the board on screen left intact for Download.
   */
  const persist = useCallback((id: string, data: ProjectData, allowEmpty: boolean) => {
    const result = saveProjectData(id, data, { allowEmpty })
    if (result.ok) {
      onSaveStatusRef.current?.({ projectId: id, status: 'ok' })
    } else if (result.reason === 'storage-failed') {
      console.error(`[cm-workshop] Could not save project ${id}: ${result.detail}`)
      onSaveStatusRef.current?.({ projectId: id, status: 'write-failed', detail: result.detail })
    }
    // 'refused-empty' is the guard doing its job; nothing to tell the user
  }, [])
  // Edges are stored as React Flow holds them, minus its `selected` flag: UI
  // state, and a board saved with it would reopen with an edge selected that
  // Backspace would then act on.
  const serializeEdges = useCallback(
    (es: Edge[]) => es.map(({ selected: _selected, ...e }) => e),
    []
  )
  // The project-load effect flushes the outgoing board through this ref so
  // its dependency list, which gates when a load runs, need not change.
  const persistRef = useRef(persist)
  useEffect(() => {
    persistRef.current = persist
  }, [persist])
  const fitViewRef = useRef<(() => void) | null>(null)
  const jumpToRef = useRef<((nodeId: string) => void) | null>(null)

  // Changes only when images are added or removed — NOT when nodes move.
  const imageKey = nodes
    .filter((n) => n.type === 'image')
    .map((n) => n.id)
    .sort()
    .join(',')

  // Persist image blobs. Keyed on imageKey so dragging never rewrites
  // multi-megabyte base64 payloads to IndexedDB.
  useEffect(() => {
    if (!restoredRef.current) return

    const imageNodes = nodesRef.current.filter((n) => n.type === 'image')

    listImageIds().then((storedIds) => {
      // Keep any blob referenced by ANY project, plus the open board (whose
      // newest images may not be written to the project record yet). Scoping
      // this to the current board would delete other projects' images.
      const keep = allImageNodeIds()
      // The open board (whose newest images may not be saved yet), each sewn
      // image's recorded pieces (so it can be unsewn after a reload), and
      // anything undo or redo could bring back (a deleted image, a sewn
      // board's originals), or restoring it would show an empty frame. Only
      // ever widens the set.
      const keepImage = (n: Node) => {
        keep.add(n.id)
        for (const p of (n.data as unknown as ImageNodeData).pieces ?? []) keep.add(p.id)
      }
      imageNodes.forEach(keepImage)
      for (const snap of [...undoStackRef.current, ...redoStackRef.current]) {
        for (const n of snap.nodes) if (n.type === 'image') keepImage(n)
      }

      const stale = storedIds.filter((id) => !keep.has(id))
      if (stale.length) {
        deleteImages(stale).catch(() => {})
        stale.forEach((id) => savedImagesRef.current.delete(id))
      }
      for (const n of imageNodes) {
        if (savedImagesRef.current.has(n.id)) continue
        const { imageUrl } = n.data as unknown as ImageNodeData
        if (!imageUrl) continue
        savedImagesRef.current.add(n.id)
        saveImage(n.id, imageUrl).catch(() => savedImagesRef.current.delete(n.id))
      }
    }).catch(() => {})
  }, [imageKey])

  // Strip callbacks and image blobs so only plain data is persisted. React
  // Flow's `selected` flag goes too: it is UI state, and a board saved with it
  // would reopen with a card ringed and the selection toolbar up.
  const serializeNodes = useCallback(
    (ns: Node[]) =>
      ns.map(({ selected: _selected, ...n }) => {
        if (n.type === 'contentType') {
          // Everything callback-shaped is dropped, plus two pieces of derived
          // state: `hasClipboard` is transient, and `kinds` is global config
          // re-injected on load — persisting it would copy the whole kinds
          // array into every single node.
          const {
            onAddField, onDeleteField, onCopyField, onPasteField, onDropField,
            onReorderField, onUpdateField, onTraceField, onRenameType, onSetTypeKind,
            onSetTypeEmoji, onDeleteType, onDuplicateType,
            hasClipboard, kinds: _kinds,
            // Transient UI state: never persisted. It only ever exists on the
            // render-time copy, but strip it so a future change can't leak it.
            tracedFieldColors: _tc, traceTargetColor: _ttc,
            isJumpTarget: _ijt, isIncomingTraceSubject: _iits, incomingTraceSourceColor: _itsc,
            compareColumn: _ccol, ...rest
          } = n.data as unknown as ContentTypeNodeData
          return { ...n, data: rest }
        }
        if (n.type === 'image') {
          const { onDelete, onUnsew, imageUrl, ...rest } = n.data as unknown as ImageNodeData
          return { ...n, data: rest }
        }
        if (n.type === 'sticky') {
          const { onChangeText, onChangeColor, onDelete, ...rest } = n.data as unknown as StickyNodeData
          return { ...n, data: rest }
        }
        return n
      }),
    []
  )

  // Which project the in-memory board belongs to
  const loadedProjectRef = useRef<string | null>(null)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Undo / redo ─────────────────────────────────────────────────────
  // Snapshots hold serialized nodes (no callbacks or image blobs) plus edges.
  // Callbacks are re-attached on restore, exactly as the project loader does,
  // so an undone node stays interactive.
  // Set while an undo/redo is being applied, so the resulting state change
  // isn't itself recorded as a new history entry.
  const applyingHistoryRef = useRef(false)
  const HISTORY_LIMIT = 50

  const snapshot = useCallback(
    (): Snapshot => ({
      nodes: serializeNodes(nodesRef.current) as Node[],
      edges: serializeEdges(edgesRef.current),
    }),
    [serializeNodes, serializeEdges]
  )

  /** Records the current state as an undo point. Call BEFORE mutating. */
  const pushHistory = useCallback(() => {
    if (applyingHistoryRef.current || !restoredRef.current) return
    undoStackRef.current.push(snapshot())
    if (undoStackRef.current.length > HISTORY_LIMIT) undoStackRef.current.shift()
    // Any new action invalidates the redo branch
    redoStackRef.current = []
    syncHistory()
  }, [snapshot, syncHistory])

  /** Re-attaches callbacks to serialized nodes so they work after restore. */
  const rehydrate = useCallback(
    (ns: Node[]): Node[] =>
      ns.map((n) => {
        if (n.type === 'contentType') {
          const d = n.data as unknown as {
            label: string; fields: ContentField[]; kind?: ContentTypeKind; emoji?: string
          }
          return {
            ...n,
            data: makeContentTypeData(d.label, d.fields, d.kind, d.emoji) as unknown as Record<string, unknown>,
          }
        }
        if (n.type === 'image') {
          // imageUrl was stripped for the snapshot; recover it from the live
          // node, since the blob itself never changes once created.
          const live = nodesRef.current.find((x) => x.id === n.id)
          const imageUrl = (live?.data as unknown as ImageNodeData | undefined)?.imageUrl ?? ''
          return { ...n, data: { ...n.data, imageUrl, onDelete: handleDeleteImage, onUnsew: unsewImage } }
        }
        if (n.type === 'sticky') {
          const d = n.data as unknown as { text: string; color?: string }
          return {
            ...n,
            width: n.width ?? 200,
            height: n.height ?? 200,
            data: makeStickyData(d.text, d.color) as unknown as Record<string, unknown>,
          }
        }
        return n
      }),
    [makeContentTypeData, handleDeleteImage, unsewImage, makeStickyData]
  )

  const applySnapshot = useCallback(
    (snap: Snapshot) => {
      applyingHistoryRef.current = true
      const restored = rehydrate(snap.nodes)
      setNodes(restored)
      setEdges(snap.edges)
      // Cleared after the state updates have flushed
      setTimeout(() => { applyingHistoryRef.current = false }, 0)
      // An image whose node was gone when the snapshot was taken (deleted, or
      // sewn into another) has no live imageUrl to copy; its blob is still in
      // IndexedDB, because cleanup keeps everything history refers to.
      for (const n of restored) {
        if (n.type !== 'image' || (n.data as unknown as ImageNodeData).imageUrl) continue
        loadImage(n.id).then((url) => {
          if (!url) return
          setNodes((nds) => nds.map((x) => (x.id === n.id && !(x.data as unknown as ImageNodeData).imageUrl ? { ...x, data: { ...x.data, imageUrl: url } } : x)))
        }).catch(() => {})
      }
    },
    [rehydrate, setNodes, setEdges]
  )

  // Handlers above reach pushHistory through this ref
  useLayoutEffect(() => { pushHistoryRef.current = pushHistory })

  const undo = useCallback(() => {
    const prev = undoStackRef.current.pop()
    if (!prev) return
    redoStackRef.current.push(snapshot())
    applySnapshot(prev)
    syncHistory()
  }, [snapshot, applySnapshot, syncHistory])

  const redo = useCallback(() => {
    const next = redoStackRef.current.pop()
    if (!next) return
    undoStackRef.current.push(snapshot())
    applySnapshot(next)
    syncHistory()
  }, [snapshot, applySnapshot, syncHistory])

  useLayoutEffect(() => {
    historyActionsRef.current = { undo, redo }
  }, [undo, redo])

  const canUndo = !sewing && historyDepth.undo > 0
  const canRedo = !sewing && historyDepth.redo > 0
  const onHistoryChangeRef = useRef(onHistoryChange)
  useLayoutEffect(() => {
    onHistoryChangeRef.current = onHistoryChange
  }, [onHistoryChange])
  useEffect(() => {
    onHistoryChangeRef.current?.({ canUndo, canRedo })
  }, [canUndo, canRedo])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return

      // Let text fields keep their own native undo
      const t = e.target as HTMLElement | null
      if (t) {
        const tag = t.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return
      }

      // An open dialog keeps the key, even with no field focused: undo would
      // change the board out of sight, and the sew dialog would be left
      // holding stale pieces
      if (sewing || dialogOpen()) return

      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [undo, redo, sewing])

  // Persist the board, debounced so a drag produces one write on settle
  // rather than one per animation frame.
  useEffect(() => {
    if (!restoredRef.current || savePausedRef.current) return
    const target = loadedProjectRef.current
    if (!target) return

    saveTimerRef.current = setTimeout(() => {
      const allowEmpty = clearIntentRef.current
      persist(target, { nodes: serializeNodes(nodes), edges: serializeEdges(edges) }, allowEmpty)
      clearIntentRef.current = false
      saveTimerRef.current = null
    }, 400)

    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    }
  }, [nodes, edges, serializeNodes, serializeEdges, persist])

  // Load the active project; on switch, flush the outgoing one first
  useEffect(() => {
    if (loadedProjectRef.current === projectId) return

    const previous = loadedProjectRef.current
    const previousPaused = savePausedRef.current
    if (previous) {
      // A debounced save may still be pending for the project we're leaving
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      // Never flush a board that did not load intact
      if (!savePausedRef.current) {
        persistRef.current(previous, { nodes: serializeNodes(nodesRef.current), edges: serializeEdges(edgesRef.current) }, clearIntentRef.current)
      }
    }

    // History belongs to one board; carrying it across a switch would let an
    // undo paste another project's contents in.
    undoStackRef.current = []
    redoStackRef.current = []
    // A trace, a pending comparison, or an open delete prompt all name node
    // ids from the outgoing board
    setTracedFields([])
    clearCompare()
    clearIncomingTrace()
    cancelPendingDelete()

    // Block saving until the incoming board is in memory, so an empty canvas
    // can't overwrite the project we're about to read.
    restoredRef.current = false
    savePausedRef.current = false
    loadedProjectRef.current = projectId

    let cancelled = false
    const load = async () => {
      const data = loadProjectData(projectId)
      const parsed = (data?.nodes ?? []) as Node[]
      const storedEdges = (data?.edges ?? []) as Edge[]

      const restored = await Promise.all(
        parsed.map(async (stored) => {
          // Saves from before serializeNodes dropped it may carry React Flow's
          // `selected`; a reopened board starts with nothing selected.
          const { selected: _wasSelected, ...n } = stored
          if (n.type === 'contentType') {
            const d = n.data as { label: string; fields: ContentField[]; kind?: ContentTypeKind; emoji?: string }
            // Boards saved before the field-type list was corrected may hold
            // retired ids (shortText, integer, array); remap them on load.
            const fields = (d.fields ?? []).map((f) => ({ ...f, type: migrateFieldType(f.type) }))
            return { ...n, data: makeContentTypeData(d.label, fields, d.kind, d.emoji) as unknown as Record<string, unknown> }
          }
          if (n.type === 'image') {
            const imageUrl = await loadImage(n.id) ?? ''
            // Came out of IndexedDB, so it's already persisted
            if (imageUrl) savedImagesRef.current.add(n.id)
            return { ...n, data: { ...n.data, imageUrl, onDelete: handleDeleteImage, onUnsew: unsewImage } }
          }
          if (n.type === 'sticky') {
            const d = n.data as unknown as { text: string; color?: string }
            return {
              ...n,
              // Stickies saved before resizing existed carry no dimensions
              width: n.width ?? 200,
              height: n.height ?? 200,
              data: makeStickyData(d.text, d.color) as unknown as Record<string, unknown>,
            }
          }
          return n
        })
      )

      // A newer switch may have started while we awaited the image reads
      if (cancelled || loadedProjectRef.current !== projectId) return

      // Would saving this board right now write back what we just read?
      // If not, the load lost something, and saving is paused for this
      // project so the stored copy stays as it is (see lib/load-integrity).
      // Nodes only: edges go from storage into state untouched, so there is
      // nothing to compare. If this load ever starts transforming edges, pass
      // storedEdges and the transformed edges here as well.
      const integrity = checkLoadIntegrity({ nodes: parsed }, { nodes: serializeNodes(restored) })
      if (!integrity.ok) {
        savePausedRef.current = true
        console.error(`[cm-workshop] Project ${projectId} did not load intact (${integrity.detail}). Saving paused.`)
      }
      onSaveStatusRef.current?.(
        integrity.ok
          ? { projectId, status: 'ok' }
          : { projectId, status: 'load-mismatch', detail: integrity.detail }
      )

      setNodes(restored)
      // Saves from before serializeEdges existed may carry a selected edge
      setEdges(serializeEdges(storedEdges))
      restoredRef.current = true
      setTimeout(() => fitViewRef.current?.(), 50)
    }

    load()
    return () => {
      cancelled = true
      // If the load never finished, give the claim back. React StrictMode
      // (dev only) runs this cleanup straight after the first run and then
      // re-runs the effect; without this the re-run saw the project already
      // claimed, returned early, and the board stayed empty for the whole
      // session. The same guard matters in production when projectId changes
      // again mid-load: the in-memory nodes still belong to `previous`, so
      // the next run must flush them under that id, not the one that never
      // arrived.
      const claim = releaseClaim(
        { loadedProject: loadedProjectRef.current, savePaused: savePausedRef.current },
        projectId,
        restoredRef.current,
        { loadedProject: previous, savePaused: previousPaused }
      )
      loadedProjectRef.current = claim.loadedProject
      savePausedRef.current = claim.savePaused
    }
  }, [projectId, makeContentTypeData, handleDeleteImage, unsewImage, makeStickyData, setNodes, setEdges, serializeNodes, serializeEdges, clearCompare, clearIncomingTrace, cancelPendingDelete])

  // Delete selected nodes/edges.
  //
  // Handled here rather than via React Flow's `deleteKeyCode` for two reasons:
  // on macOS the key labelled "delete" reports as Backspace (forward-delete is
  // Fn+Delete), and doing it ourselves guarantees the shortcut can never fire
  // while a text field has focus, so backspacing in a name field edits text
  // instead of destroying the selection.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      // The sew dialog owns the keyboard while open: Escape closes it, arrows
      // nudge its pieces, and Backspace must not reach the selection behind it
      if (sewing) return
      if (e.key === 'Escape') { setTracedFields([]); clearCompare(); clearIncomingTrace(); cancelPendingDelete(); return }
      if (e.key !== 'Backspace' && e.key !== 'Delete') return

      // Never hijack a keystroke meant for a text field
      const t = e.target as HTMLElement | null
      if (t) {
        const tag = t.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable) return
      }

      // Placement mode owns the keyboard until it resolves (Esc cancels)
      if (placement) return

      if (!deleteSelection()) return
      e.preventDefault()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [placement, sewing, deleteSelection, clearCompare, clearIncomingTrace, cancelPendingDelete])

  // Arrow keys nudge the selection when nothing else has the keyboard: 5px,
  // 20px with Shift, as React Flow nudges from a focused card (that path
  // calls preventDefault, so it is not moved twice). Focus on anything but
  // the page or the board itself keeps the key, and so does any open
  // overlay: the comparison panel, or a dialog.
  useEffect(() => {
    const STEP: Record<string, { x: number; y: number }> = {
      ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 }, ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 },
    }
    function onKeyDown(e: KeyboardEvent) {
      const dir = STEP[e.key]
      if (!dir || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      if (sewing || placement || addFieldTarget || pendingDelete || compareShown) return
      if (dialogOpen()) return
      const t = e.target as HTMLElement | null
      if (t && t !== document.body && !(t.classList.contains('react-flow') || t.classList.contains('react-flow__pane'))) return
      const movable = (n: Node) => !!n.selected && n.draggable !== false
      if (!nodesRef.current.some(movable)) return
      e.preventDefault()
      recordNudge()
      const by = e.shiftKey ? 20 : 5
      setNodes((nds) => nds.map((n) => (movable(n)
        ? { ...n, position: { x: n.position.x + dir.x * by, y: n.position.y + dir.y * by } }
        : n)))
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sewing, placement, addFieldTarget, pendingDelete, compareShown, recordNudge, setNodes])

  // Flush on tab close. Saves are debounced 400ms, so a change made just
  // before closing would otherwise never reach storage.
  useEffect(() => {
    function flush() {
      if (!restoredRef.current || savePausedRef.current) return
      const target = loadedProjectRef.current
      if (!target) return
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
      persist(target, { nodes: serializeNodes(nodesRef.current), edges: serializeEdges(edgesRef.current) }, clearIntentRef.current)
    }

    window.addEventListener('beforeunload', flush)
    // pagehide also covers the cases where beforeunload doesn't fire reliably
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('beforeunload', flush)
      window.removeEventListener('pagehide', flush)
    }
  }, [serializeNodes, serializeEdges, persist])

  // Apply alignment snapping by correcting the position change before React
  // Flow commits it, rather than overriding position mid-drag (which fights
  // the drag handler and causes jitter).
  const onNodesChangeSnapped = useCallback(
    (changes: NodeChange<Node>[]) => {
      type PosChange = Extract<NodeChange<Node>, { type: 'position' }>
      const posChanges = changes.filter((c): c is PosChange => c.type === 'position')
      const drag = posChanges[0]

      // Resizing emits a dimensions change per frame with resizing:true and a
      // final one with resizing:false, so record once at the start of the
      // gesture, as with dragging. Only changes that carry the flag count:
      // re-measurements arrive between frames without it, and treating one
      // of those as the end of the gesture recorded a history entry per frame.
      type DimChange = Extract<NodeChange<Node>, { type: 'dimensions' }>
      for (const c of changes) {
        if (c.type !== 'dimensions' || typeof (c as DimChange).resizing !== 'boolean') continue
        if ((c as DimChange).resizing) {
          if (!resizingRef.current) {
            resizingRef.current = true
            pushHistoryRef.current()
          }
        } else {
          resizingRef.current = false
        }
      }

      // React Flow's nudge from a focused card: a position change that is not
      // part of a drag gesture
      if (drag && drag.dragging === false && !draggingRef.current) recordNudge()

      if (drag?.dragging && drag.position) {
        // One history entry per gesture: record on the first frame only.
        if (!draggingRef.current) {
          draggingRef.current = true
          pushHistoryRef.current()
        }
        // Snap only for a single-node drag; multi-select keeps relative layout
        if (posChanges.length === 1) {
          // Read through the ref rather than depending on `nodes`, so this
          // handler keeps one identity across a drag instead of being rebuilt
          // (and handed back to React Flow) on every frame.
          const all = nodesRef.current
          const dragged = all.find((n) => n.id === drag.id)
          if (dragged) {
            const { position, guides: g } = snapPosition(dragged, drag.position, all)
            drag.position = position
            lastSnapRef.current = { id: drag.id, position }
            setGuides(g)
          }
        }
      } else if (drag && !drag.dragging) {
        draggingRef.current = false
        // Drag released. React Flow derives this final position from its own
        // drag delta, not from the snapped value we wrote during the drag, so
        // without this the node jumps back off the guide by the snap offset.
        if (drag.position && lastSnapRef.current?.id === drag.id) {
          drag.position = lastSnapRef.current.position
        }
        lastSnapRef.current = null
        setGuides(NO_GUIDES)
      }

      // While a box is drawn the board decides the selection itself (see
      // onSelectionStart), so React Flow's own select changes are dropped
      if (boxActiveRef.current && changes.some((c) => c.type === 'select')) {
        changes = changes.filter((c) => c.type !== 'select')
        if (changes.length === 0) return
      }

      onNodesChange(changes)
    },
    [onNodesChange, recordNudge]
  )

  /**
   * Edges and nodes as rendered, with trace highlights applied.
   *
   * Derived rather than written into the edges themselves: each edge's `style`
   * already carries whether it is a dashed back edge, so overwriting it would
   * lose that. Deriving also means clearing a trace needs no restore.
   */
  const { displayEdges, dimmedNodeIds, nodeTint, traceSummary } = (() => {
    const none = {
      displayEdges: edges,
      dimmedNodeIds: null as Set<string> | null,
      nodeTint: null as Map<string, string> | null,
      traceSummary: null as TraceSummary | null,
    }
    if (tracedFields.length === 0) return none

    // Which traced fields reach each edge, and each target type
    const edgeColor = new Map<string, number>()
    const targetHits = new Map<string, number[]>()
    const perField: { nodeId: string; fieldId: string; colorIndex: number; targets: string[] }[] = []

    tracedFields.forEach((tf, i) => {
      const handle = `field-${tf.fieldId}`
      const lit = edges.filter((e) => e.source === tf.nodeId && e.sourceHandle === handle)
      for (const e of lit) {
        // First traced field to claim an edge owns its colour. An edge can only
        // belong to one field anyway, since the handle identifies the field.
        if (!edgeColor.has(e.id)) edgeColor.set(e.id, i)
        const hits = targetHits.get(e.target) ?? []
        if (!hits.includes(i)) hits.push(i)
        targetHits.set(e.target, hits)
      }
      perField.push({ ...tf, colorIndex: i, targets: lit.map((e) => e.target) })
    })

    // No arrows drawn from any selected field: leave the board alone rather
    // than dimming everything to no purpose
    if (edgeColor.size === 0) return none

    const sourceIds = new Set(tracedFields.map((f) => f.nodeId))
    const involved = new Set<string>([...sourceIds, ...targetHits.keys()])

    // A target reached by more than one traced field is the answer to "do these
    // reference the same things?", so it gets its own marker colour.
    const shared = new Set(
      [...targetHits.entries()].filter(([, hits]) => hits.length > 1).map(([id]) => id)
    )

    const tint = new Map<string, string>()
    for (const [target, hits] of targetHits) {
      tint.set(target, hits.length > 1 ? SHARED_COLOR.line : TRACE_COLORS[hits[0]].line)
    }

    return {
      displayEdges: edges.map((e) => {
        const ci = edgeColor.get(e.id)
        if (ci === undefined) return { ...e, style: { ...e.style, opacity: 0.1 } }
        const isShared = shared.has(e.target)
        return {
          ...e,
          animated: true,
          zIndex: isShared ? 11 : 10,
          style: {
            ...e.style,
            stroke: TRACE_COLORS[ci].line,
            strokeWidth: isShared ? 4 : 3,
          },
        }
      }),
      dimmedNodeIds: new Set(
        nodes.filter((n) => n.type === 'contentType' && !involved.has(n.id)).map((n) => n.id)
      ),
      nodeTint: tint,
      traceSummary: {
        fields: perField.map((f) => ({
          label:
            (nodes.find((n) => n.id === f.nodeId)?.data as unknown as ContentTypeNodeData | undefined)
              ?.label ?? f.nodeId,
          fieldName:
            (
              (nodes.find((n) => n.id === f.nodeId)?.data as unknown as ContentTypeNodeData | undefined)
                ?.fields ?? []
            ).find((x) => x.id === f.fieldId)?.name ?? 'field',
          colorIndex: f.colorIndex,
          targetCount: f.targets.length,
        })),
        sharedLabels: [...shared].map(
          (id) =>
            (nodes.find((n) => n.id === id)?.data as unknown as ContentTypeNodeData | undefined)
              ?.label ?? id
        ),
      },
    }
  })()

  /**
   * Incoming trace: everything that references incomingTraceId, the
   * opposite question from the outgoing-trace block above. Only ever one
   * subject at a time, so this is a separate, simpler computation rather
   * than trying to force both directions into one shape — there's no
   * multi-colour "which of several traced things reach a shared target"
   * case here, since there's nothing to compare against.
   */
  const { incomingDisplayEdges, incomingDimmedNodeIds, incomingSourceIds, incomingTraceSummary } = (() => {
    const none = {
      incomingDisplayEdges: null as typeof edges | null,
      incomingDimmedNodeIds: null as Set<string> | null,
      incomingSourceIds: null as Set<string> | null,
      incomingTraceSummary: null as IncomingTraceSummary | null,
    }
    if (!incomingTraceId) return none

    const subjectNode = nodes.find((n) => n.id === incomingTraceId)
    if (!subjectNode) return none

    const incoming = edges.filter((e) => e.target === incomingTraceId)
    const sourceIds = new Set(incoming.map((e) => e.source))
    const involved = new Set<string>([incomingTraceId, ...sourceIds])

    const subjectLabel = (subjectNode.data as unknown as ContentTypeNodeData).label

    return {
      incomingDisplayEdges: edges.map((e) => {
        if (e.target !== incomingTraceId) return { ...e, style: { ...e.style, opacity: 0.1 } }
        return {
          ...e,
          animated: true,
          zIndex: 10,
          style: { ...e.style, stroke: TRACE_COLORS[0].line, strokeWidth: 3 },
        }
      }),
      incomingDimmedNodeIds: new Set(
        nodes.filter((n) => n.type === 'contentType' && !involved.has(n.id)).map((n) => n.id)
      ),
      incomingSourceIds: sourceIds,
      incomingTraceSummary: {
        subjectLabel,
        sources: incoming.map((e) => {
          const sourceNode = nodes.find((n) => n.id === e.source)
          const sourceData = sourceNode?.data as unknown as ContentTypeNodeData | undefined
          const handle = e.sourceHandle?.replace(/^field-/, '')
          const field = sourceData?.fields.find((f) => f.id === handle)
          return { label: sourceData?.label ?? e.source, fieldName: field?.name ?? 'field' }
        }),
      },
    }
  })()

  const focusView = focus && focus.projectId === projectId
    ? viewFocus(nodes.filter((n) => n.type === 'contentType').map((n) => n.id), focus.outside)
    : null
  // With no focused type left the focus ends and is forgotten, so an undo
  // brings the type back unfocused
  if (focus && focusView && focusView.focused === 0) setFocus(null)
  const focusFaded = focusView?.faded ?? null

  // The two trace directions never run at once (handleTraceField and
  // handleTraceIncoming each clear the other), so a card is dimmed by at
  // most one of these.
  const effectiveDimmedNodeIds = dimmedNodeIds ?? incomingDimmedNodeIds
  // An edge fades with a card the focus fades at either end. Without a trace
  // this is memoised on the faded ids as a string, not on `nodes`, so a drag
  // frame keeps every edge's identity and React Flow does not redraw them
  // all; a trace already rebuilds its edges on every render.
  const fadedKey = focusFaded ? [...focusFaded].join('|') : ''
  const focusEdges = useMemo(() => (fadedKey ? fadeEdgesTouching(edges, new Set(fadedKey.split('|'))) : edges), [edges, fadedKey])
  const tracing = displayEdges !== edges || incomingDisplayEdges !== null
  const tracedEdges = displayEdges !== edges ? displayEdges : incomingDisplayEdges ?? edges
  const effectiveDisplayEdges = !tracing ? focusEdges : focusFaded?.size ? fadeEdgesTouching(tracedEdges, focusFaded) : tracedEdges

  // The traced field ids go only to the cards that own them, so a card can mark
  // its active rows without every card re-rendering on each trace.
  // A click on empty canvas ends a field trace or an incoming trace, and
  // React Flow deselects on the same click. An open comparison stays: it
  // takes several clicks to build, so only Escape or its Close ends it.
  const clearHighlights = useCallback(() => {
    setTracedFields([])
    clearIncomingTrace()
    cancelPendingDelete()
  }, [clearIncomingTrace, cancelPendingDelete])

  // What the selection toolbar acts on. Derived from `nodes` directly: React
  // Flow writes `selected` there, so there is no separate selection state.
  // The board decides a box selection itself, from the press point and the
  // live pointer, on every move and on release, so what highlights while the
  // box is drawn is what ends up selected; arrows follow on release.
  const boxStartRef = useRef<{ x: number; y: number } | null>(null)
  /** Removes the window listeners of the box in progress; null when none. */
  const boxTeardownRef = useRef<(() => void) | null>(null)
  const endBox = useCallback(() => {
    boxTeardownRef.current?.()
    boxTeardownRef.current = null
    boxActiveRef.current = false
  }, [])
  // A box can end without onSelectionEnd (pointercancel from touch or an OS
  // gesture) or with the board unmounting mid-box; neither may leave the
  // board ignoring select changes
  useEffect(() => endBox, [endBox])
  const applyBox = useCallback((client: { x: number; y: number }) => {
    const a = boxStartRef.current, toFlow = screenToFlowRef.current
    if (!a || !toFlow) return null
    const b = toFlow(client)
    const taken = takenByBox(nodesRef.current, { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y })
    setNodes((nds) => (nds.some((n) => !!n.selected !== taken.has(n.id))
      ? nds.map((n) => (!!n.selected === taken.has(n.id) ? n : { ...n, selected: taken.has(n.id) }))
      : nds))
    return taken
  }, [setNodes])
  const onSelectionStart = useCallback(() => {
    endBox()
    boxStartRef.current = getBoxStartRef.current?.()?.start ?? null
    boxActiveRef.current = true
    const move = (e: PointerEvent) => { applyBox({ x: e.clientX, y: e.clientY }) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointercancel', endBox)
    boxTeardownRef.current = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointercancel', endBox)
    }
  }, [applyBox, endBox])
  const onSelectionEnd = useCallback((e: React.MouseEvent) => {
    endBox()
    const taken = applyBox({ x: e.clientX, y: e.clientY })
    boxStartRef.current = null
    if (!taken) return
    // React Flow also selected every edge touching a node it picked; an edge of
    // a node the board dropped must not stay selected, or Backspace deletes it
    setEdges((eds) => eds.map((ed) => {
      const want = taken.has(ed.source) || taken.has(ed.target)
      return !!ed.selected === want ? ed : { ...ed, selected: want }
    }))
  }, [applyBox, endBox, setEdges])

  /**
   * Appends content types to the open comparison, on the right. Refused, with
   * a notice and the matrix left as it is, when the columns would pass
   * MAX_COMPARE_FIELDS. True when nothing was refused.
   */
  const addToCompare = useCallback((typeIds: string[]) => {
    const columnsOf = (ids: string[]): TypeColumn[] => ids.flatMap((id) => {
      const n = nodesRef.current.find((x) => x.id === id)
      if (!n || n.type !== 'contentType') return []
      const d = n.data as unknown as ContentTypeNodeData
      return [{ id, label: d.label, fields: d.fields }]
    })
    const next = extendComparison(compareIds, columnsOf(compareIds), columnsOf(typeIds))
    if ('tooLarge' in next) {
      showNotice(`Not added: the comparison would hold ${next.tooLarge} fields, more than ${MAX_COMPARE_FIELDS}. It stays as it was.`)
      return false
    }
    if (next.ids.length !== compareIds.length) setCompareIds(next.ids)
    return true
  }, [compareIds, showNotice])
  const removeFromCompare = useCallback((typeId: string) => setCompareIds((ids) => ids.filter((id) => id !== typeId)), [])

  // A plain click on one card of a multi-selection narrows the selection to
  // it, as React Flow leaves an already-selected card's selection alone. A
  // drag ends without a click, so a group drag keeps the group.
  // An add-click (see MULTI_SELECT_KEYS) is React Flow's selection toggle.
  // On a content type outside an open view it also adds the type to it: a
  // faded type joins the focus, and while a comparison is open, a type not
  // yet compared adds its column (both, inside a focus, since a faded card
  // cannot be compared). Either way the card ends up selected, even when the
  // toggle had just deselected it.
  const onNodeClick = useCallback((e: React.MouseEvent, clicked: Node) => {
    if (isAddClick(e)) {
      if (clicked.type !== 'contentType') return
      const joinsFocus = !!focus?.outside.has(clicked.id)
      const joinsCompare = compareShown && !compareIds.includes(clicked.id)
      if (joinsFocus) addToFocus([clicked.id])
      const compared = joinsCompare && addToCompare([clicked.id])
      if (joinsFocus || compared) {
        setNodes((nds) => nds.map((n) => (n.id === clicked.id && !n.selected ? { ...n, selected: true } : n)))
      }
      return
    }
    setNodes((nds) => (nds.some((n) => n.selected && n.id !== clicked.id)
      ? nds.map((n) => (!!n.selected === (n.id === clicked.id) ? n : { ...n, selected: n.id === clicked.id }))
      : nds))
    setEdges((eds) => (eds.some((ed) => ed.selected) ? eds.map((ed) => (ed.selected ? { ...ed, selected: false } : ed)) : eds))
  }, [focus, addToFocus, compareShown, compareIds, addToCompare, setNodes, setEdges])

  const selectedNodeIds: string[] = []
  const selectedTypeIds: string[] = []
  const selectedImageIds: string[] = []
  const selectedSewnIds: string[] = []
  for (const n of nodes) {
    if (!n.selected) continue
    selectedNodeIds.push(n.id)
    if (n.type === 'contentType') selectedTypeIds.push(n.id)
    if (n.type === 'image') {
      selectedImageIds.push(n.id)
      if ((n.data as unknown as ImageNodeData).pieces?.length) selectedSewnIds.push(n.id)
    }
  }

  // Each compared card's column number, for its header badge. Display only:
  // set on the render copy below, never on `nodes`.
  const compareColumn = new Map<string, number>(compareOpen ? compareMany.columns.map((c, i) => [c.id, i + 1]) : [])
  const addableToCompare = compareOpen ? selectedTypeIds.filter((id) => !compareIds.includes(id)) : []

  const addableToFocus = focusFaded ? selectedTypeIds.filter((id) => focusFaded.has(id)) : []

  const displayNodes = nodes.map((n) => {
    const focusFadedHere = !!focusFaded?.has(n.id)
    const dimmed = effectiveDimmedNodeIds?.has(n.id) || focusFadedHere
    const owned = tracedFields.filter((f) => f.nodeId === n.id)
    const tint = nodeTint?.get(n.id)
    const isIncomingSubject = n.id === incomingTraceId
    const isIncomingSource = incomingSourceIds?.has(n.id) ?? false
    const jumpTarget = jumpTargetId === n.id
    const column = compareColumn.get(n.id)
    if (
      !dimmed && owned.length === 0 && !tint && !jumpTarget &&
      !isIncomingSubject && !isIncomingSource && !column
    ) return n

    const traced: Record<string, string> = {}
    for (const f of owned) traced[f.fieldId] = TRACE_COLORS[tracedFields.indexOf(f)].line
    // A selected card faded by the focus stays readable, so nothing gets
    // deleted that nobody could see
    const style = dimmed ? { style: { ...n.style, opacity: focusFadedHere && n.selected ? 0.6 : 0.3 } } : {}
    // Only dimmed: the card keeps its data object, so its memoised body does
    // not re-render on every drag frame of a large faded board
    if (owned.length === 0 && !tint && !jumpTarget && !isIncomingSubject && !isIncomingSource && !column) return { ...n, ...style }

    return {
      ...n,
      ...style,
      data: {
        ...n.data,
        ...(owned.length ? { tracedFieldColors: traced } : {}),
        ...(tint ? { traceTargetColor: tint } : {}),
        ...(jumpTarget ? { isJumpTarget: true } : {}),
        ...(isIncomingSubject ? { isIncomingTraceSubject: true } : {}),
        ...(isIncomingSource ? { incomingTraceSourceColor: TRACE_COLORS[0].line } : {}),
        ...(column ? { compareColumn: column } : {}),
      },
    }
  })

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', position: 'relative', cursor: isPlacing ? (isPulling ? 'grabbing' : 'crosshair') : 'default' }}
    >
      <input
        ref={toolFileInputRef}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={handleToolFileChange}
      />
      <ReactFlow
        nodes={displayNodes}
        edges={effectiveDisplayEdges}
        onNodesChange={onNodesChangeSnapped}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onPaneClick={clearHighlights}
        onNodeClick={onNodeClick}
        onSelectionStart={onSelectionStart}
        onSelectionEnd={onSelectionEnd}
        nodeTypes={nodeTypes}
        deleteKeyCode={null}
        /* Only cards in (or partly in) the viewport are mounted. Each card is
           a heavy piece of DOM (a draggable row, icon and handle per field),
           which on a large model is what keeps pan and zoom smooth. React
           Flow still renders every card once until it has been measured, so
           fitView, layout and bounds all see real sizes. Off during PNG
           export, which needs every card in the DOM (see exportImage). */
        onlyRenderVisibleElements={!exporting}
        minZoom={0.1}
        maxZoom={8}
        /* Miro's model, which this tool already borrows elsewhere: a drag on
           empty canvas draws a selection box, scrolling moves the board, and
           zoom is pinch or Cmd/Ctrl+scroll (React Flow's zoomActivationKeyCode
           default). Panning by drag stays on the middle and right buttons and
           on Space+left-drag (panActivationKeyCode default), so a mouse
           without a trackpad still has a free pan. Shift+drag also selects,
           as before. Both are off while placing: the capturing pointerdown
           in the placement effect lands the item and React Flow never sees
           the press, but the props say so explicitly.
           A card only has to touch the box to be taken, not sit wholly
           inside it, so a loose box around tall cards still catches them.
           See MULTI_SELECT_KEYS for the add-to-selection click. */
        panOnDrag={isPlacing ? false : [1, 2]}
        selectionOnDrag={!isPlacing}
        panOnScroll
        zoomOnScroll={false}
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode={MULTI_SELECT_KEYS}
        /* No invisible 20px hit band around each edge: on a dense model those
           bands overlap and swallow the drag used to pan the board. Edges stay
           clickable via their visible stroke (see globals.css). */
        defaultEdgeOptions={{ interactionWidth: 0 }}
      >
        <FlowControls fitViewRef={fitViewRef} jumpToRef={jumpToRef} screenToFlowRef={screenToFlowRef} getZoomRef={getZoomRef} boxStartRef={getBoxStartRef} />

        {!isPlacing && (
          <SelectionToolbar
            key={selectedNodeIds.join(',')}
            nodeIds={selectedNodeIds}
            typeIds={selectedTypeIds}
            imageIds={selectedImageIds}
            sewnIds={selectedSewnIds}
            kinds={kinds}
            onCompare={compareTypes}
            onFocus={focusTypes}
            referencedById={incomingTraceId}
            onReferencedBy={handleTraceIncoming}
            onSetKind={setKindForTypes}
            onEditKinds={onEditKinds}
            onDuplicate={duplicateTypes}
            onDelete={deleteSelection}
            onSew={sewImages}
            onUnsew={unsewImage}
          />
        )}

        {/* Alignment guides, drawn in flow space so they pan/zoom with the canvas */}
        <ViewportPortal>
          {guides.x.map((x) => (
            <div
              key={`gx-${x}`}
              style={{
                position: 'absolute',
                left: x,
                top: -50000,
                width: 1,
                height: 100000,
                background: '#ec4899',
                pointerEvents: 'none',
                zIndex: 1000,
              }}
            />
          ))}
          {guides.y.map((y) => (
            <div
              key={`gy-${y}`}
              style={{
                position: 'absolute',
                top: y,
                left: -50000,
                height: 1,
                width: 100000,
                background: '#ec4899',
                pointerEvents: 'none',
                zIndex: 1000,
              }}
            />
          ))}
        </ViewportPortal>
        <Background variant={BackgroundVariant.Dots} gap={16} size={1} color="#e5e7eb" />
        <Controls />
        <MiniMap
          nodeColor={(n) => (n.type === 'image' ? '#e5e7eb' : '#0f1042')}
          maskColor="rgba(255,255,255,0.7)"
        />
      </ReactFlow>

      {/* Placement ghost */}
      {placement && ghostPos && (
        <div
          style={{
            position: 'absolute',
            left: ghostPos.x,
            top: ghostPos.y,
            pointerEvents: 'none',
            opacity: 0.75,
            transform: 'translate(0, 0)',
          }}
        >
          {placement.type === 'sticky' ? (
            // Drawn at board scale, so the note being pulled is the note that
            // lands: zoomed out it shrinks, zoomed in it grows.
            <div
              style={{
                width: STICKY_SIZE * ghostPos.zoom,
                height: STICKY_SIZE * ghostPos.zoom,
                background: DEFAULT_STICKY_COLOR,
                borderRadius: 2,
                boxShadow: '0 4px 12px rgba(0,0,0,0.2)',
              }}
            />
          ) : placement.type === 'imagePick' ? (
            // 4:3 placeholder; the real height is unknown until a file is picked.
            <div
              style={{
                width: IMAGE_NODE_WIDTH * ghostPos.zoom,
                height: IMAGE_NODE_WIDTH * 0.75 * ghostPos.zoom,
                background: 'rgba(255,255,255,0.9)',
                border: '2px dashed #9ca3af',
                borderRadius: 8,
                boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
              }}
            />
          ) : placement.type === 'contentType' ? (
            // A title pill, not a preview of the card: the card's real width (200-420, see estimateCardSize) and height depend on its title and fields.
            <div style={{ width: 200, background: '#0f1042', borderRadius: 6, padding: '4px 10px', color: 'white', fontSize: 12, fontWeight: 700, boxShadow: '0 4px 12px rgba(0,0,0,0.2)' }}>
              {placement.name}
            </div>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- a data-URL ghost under the cursor; nothing for next/image to optimise
            <img
              src={placement.imageUrl}
              alt=""
              style={{ width: IMAGE_NODE_WIDTH * ghostPos.zoom, borderRadius: 8, border: '2px solid #1773eb', boxShadow: '0 4px 12px rgba(0,0,0,0.2)', display: 'block' }}
            />
          )}
          <div style={{ textAlign: 'center', marginTop: 4, fontSize: 11, color: '#6b7280', background: 'white', borderRadius: 4, padding: '2px 6px', display: 'inline-block' }}>
            {isPulling
              ? placement.type === 'imagePick' ? 'Release to choose an image · Esc to cancel' : 'Release to place · Esc to cancel'
              : 'Click to place · Esc to cancel'}
          </div>
        </div>
      )}

      {focusView && bannerSlot && createPortal(
        <div
          className="pointer-events-auto flex items-center gap-3 bg-white border border-gray-200 rounded-xl shadow-lg px-3 py-1.5 text-xs text-gray-700 whitespace-nowrap"
          role="status"
          data-testid="focus-banner"
        >
          <span>Focused on {focusView.focused} of {focusView.total} types</span>
          {addableToFocus.length > 0 && (
            <button className="font-medium text-blue-700 hover:text-blue-900 transition-colors" onClick={() => addToFocus(addableToFocus)}>
              Add selected
            </button>
          )}
          <button className="font-medium text-blue-700 hover:text-blue-900 transition-colors" onClick={showAll}>
            Show all
          </button>
        </div>,
        bannerSlot,
      )}

      {/* Trace legend. The shared list is the point of comparing two fields. */}
      {traceSummary && (
        <div className="absolute bottom-4 left-4 z-40 bg-white border border-gray-200 rounded-xl shadow-xl p-3 max-w-xs">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className="text-[11px] font-bold text-gray-900">Tracing</p>
            <button
              className="text-[11px] text-gray-400 hover:text-gray-700 transition-colors"
              onClick={() => setTracedFields([])}
            >
              Clear
            </button>
          </div>

          <div className="space-y-1">
            {traceSummary.fields.map((f, i) => (
              <div key={i} className="flex items-center gap-2 text-[11px]">
                <span
                  className="flex-shrink-0 rounded"
                  style={{ width: 10, height: 10, backgroundColor: TRACE_COLORS[f.colorIndex].line }}
                />
                <span className="text-gray-700 truncate">
                  {f.label}.<strong>{f.fieldName}</strong>
                </span>
                <span className="text-gray-400 flex-shrink-0 ml-auto">
                  {f.targetCount === 0 ? 'none' : `${f.targetCount} target${f.targetCount === 1 ? '' : 's'}`}
                </span>
              </div>
            ))}
          </div>

          {traceSummary.fields.length > 1 && (
            <div className="mt-2 pt-2 border-t border-gray-100">
              {traceSummary.sharedLabels.length > 0 ? (
                <>
                  <div className="flex items-center gap-1.5 mb-1">
                    <span
                      className="flex-shrink-0 rounded"
                      style={{ width: 10, height: 10, backgroundColor: SHARED_COLOR.line }}
                    />
                    <span className="text-[11px] font-medium text-gray-700">
                      Both reference
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-500 break-words">
                    {traceSummary.sharedLabels.join(', ')}
                  </p>
                </>
              ) : (
                <p className="text-[11px] text-gray-500">No targets in common.</p>
              )}
            </div>
          )}

          {traceSummary.fields.length === 1 && (
            <p className="text-[10px] text-gray-400 mt-2 pt-2 border-t border-gray-100">
              &#8984;-click another reference field to compare
            </p>
          )}
        </div>
      )}

      {/* The opposite question from the panel above: what references THIS
          type, rather than what one of its fields points to. */}
      {incomingTraceSummary && (
        <div className="absolute bottom-4 left-4 z-40 bg-white border border-gray-200 rounded-xl shadow-xl p-3 max-w-xs">
          <div className="flex items-center justify-between gap-3 mb-2">
            <p className="text-[11px] font-bold text-gray-900 truncate">
              References to <span className="font-normal text-gray-600">{incomingTraceSummary.subjectLabel}</span>
            </p>
            <button
              className="text-[11px] text-gray-400 hover:text-gray-700 transition-colors flex-shrink-0"
              onClick={clearIncomingTrace}
            >
              Clear
            </button>
          </div>

          {incomingTraceSummary.sources.length === 0 ? (
            <p className="text-[11px] text-gray-500">Nothing references this type yet.</p>
          ) : (
            <div className="space-y-1">
              {incomingTraceSummary.sources.map((s, i) => (
                <div key={i} className="flex items-center gap-2 text-[11px]">
                  <span
                    className="flex-shrink-0 rounded"
                    style={{ width: 10, height: 10, backgroundColor: TRACE_COLORS[0].line }}
                  />
                  <span className="text-gray-700 truncate">
                    {s.label}.<strong>{s.fieldName}</strong>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* A short message about something the board did, such as a sewn
          image whose originals could not all be found. */}
      {notice && (
        <div className="absolute bottom-4 left-4 z-40 bg-white border border-amber-200 rounded-xl shadow-xl px-3 py-2 text-[11px] text-amber-800" role="status" data-testid="board-notice">
          {notice}
        </div>
      )}

      {/* Structural comparison: which fields content types share, where
          they differ, and which are unique to one. Aimed at the "do we
          really need both of these?" question from a model review. */}
      {compareMany && 'tooLarge' in compareMany && (
        <div className="absolute bottom-4 left-4 z-40 bg-white border border-gray-200 rounded-xl shadow-xl px-3 py-2 text-[11px] text-gray-600 flex items-center gap-3" data-testid="compare-too-large">
          <span>Too many fields to compare at once ({compareMany.tooLarge}). Select fewer types.</span>
          <button className="text-gray-400 hover:text-gray-700 transition-colors" onClick={clearCompare}>Close</button>
        </div>
      )}
      {compareMany && !('tooLarge' in compareMany) && (
        <CompareMatrix
          result={compareMany}
          onClose={clearCompare}
          onRemove={removeFromCompare}
          addable={addableToCompare.length}
          onAddSelected={() => addToCompare(addableToCompare)}
        />
      )}

      {addFieldTarget && (
        <AddFieldModal
          nodeId={addFieldTarget}
          onAdd={handleFieldAdded}
          onClose={() => setAddFieldTarget(null)}
        />
      )}

      {sewing && (
        <SewDialog pieces={sewing} onConfirm={confirmSew} onCancel={() => setSewing(null)} />
      )}

      {pendingDelete && (
        <DeleteTypeConfirm
          pending={pendingDelete.summary}
          onConfirm={confirmPendingDelete}
          onCancel={cancelPendingDelete}
        />
      )}
    </div>
  )
}
