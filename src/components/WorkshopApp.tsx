'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { PlusSquare, Settings, UploadCloud, DownloadCloud, HelpCircle, Share2, Network, Image as ImageDownloadIcon, ChevronDown, Search, X, Undo2, Redo2 } from 'lucide-react'
import FieldLibrary from '@/components/FieldLibrary'
import ContentfulExportModal from '@/components/ContentfulExportModal'
import ContentfulImportModal from '@/components/ContentfulImportModal'
import ProjectMenu from '@/components/ProjectMenu'
import KindSettingsModal from '@/components/KindSettingsModal'
import { ensureCurrentProject, setCurrentProjectId, findProjectByName, createProjectWithData, snapshotBeforeUpgrade, STORAGE_VERSION, STORAGE_FAILED_EVENT, type StorageFailedDetail } from '@/lib/projects'
import SaveStatusBanner from '@/components/SaveStatusBanner'
import { loadKinds } from '@/lib/kind-config'
import { hasSeenTour, hasSeenNavHint, markNavHintSeen, hasSeenCardsHint, markCardsHintSeen } from '@/lib/tour'
import { buildSampleModel, SAMPLE_PROJECT_NAME } from '@/lib/sample-model'
import ShareModal from '@/components/ShareModal'
import ShareOpenPrompt from '@/components/ShareOpenPrompt'
import { clearShareFromUrl, decodeShare, readShareFromUrl, type SharePayload } from '@/lib/share'
import { createProjectFromShare, replaceProjectFromShare } from '@/lib/projects'
import TourGuide from '@/components/TourGuide'
import { DEFAULT_KINDS, type KindDef } from '@/lib/field-type-meta'
import { isMac } from '@/lib/platform'
import { fitBar, DROP_ORDER, type BarFit, type Droppable } from '@/lib/bar-fit'

const Canvas = dynamic(() => import('@/components/Canvas'), { ssr: false })

interface CanvasActions {
  addContentType: (name: string) => void
  addImageNode: (file: File) => void
  addSticky: () => void
  pullTool: (kind: 'sticky' | 'image', at: { x: number; y: number }) => void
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
  undo: () => void
  redo: () => void
}

export default function WorkshopApp() {
  const actionsRef = useRef<CanvasActions | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const shareMenuRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const moreMenuRef = useRef<HTMLDivElement>(null)

  const [typeName, setTypeName] = useState('')
  const [fit, setFit] = useState<BarFit>({ wordmark: true, projectMax: PROJECT_MAX, hidden: [] })
  const [showMoreMenu, setShowMoreMenu] = useState(false)
  // More is only open while it holds something
  const moreOpen = showMoreMenu && fit.hidden.length > 0
  const [showCfExport, setShowCfExport] = useState(false)
  const [showCfImport, setShowCfImport] = useState(false)
  const [showTour, setShowTour] = useState(false)
  const [showShareMenu, setShowShareMenu] = useState(false)
  const [showShareModal, setShowShareModal] = useState(false)
  const [errorToast, setErrorToast] = useState<string | null>(null)
  const [navHint, setNavHint] = useState(false)
  const dismissNavHint = useCallback(() => { markNavHintSeen(); setNavHint(false) }, [])
  const [cardsHint, setCardsHint] = useState(false)
  const dismissCardsHint = useCallback(() => { markCardsHintSeen(); setCardsHint(false) }, [])
  const [incoming, setIncoming] = useState<SharePayload | null>(null)
  const [arrangeNote, setArrangeNote] = useState<
    | { mode: 'reference'; cycles: string[][]; orphans: number }
    | { mode: 'kind'; groups: number; unassigned: number }
    | null
  >(null)
  const [showArrangeMenu, setShowArrangeMenu] = useState(false)
  const arrangeMenuRef = useRef<HTMLDivElement>(null)
  // Resolved on the client only — localStorage isn't available during SSR
  const [projectId, setProjectId] = useState<string | null>(null)
  const [kinds, setKinds] = useState<KindDef[]>(DEFAULT_KINDS)
  const [showKindSettings, setShowKindSettings] = useState(false)
  const [typeSearch, setTypeSearch] = useState('')
  const [showTypeSearch, setShowTypeSearch] = useState(false)
  const [typeSearchIndex, setTypeSearchIndex] = useState(0)
  // Read from actionsRef only inside handlers below, never during render —
  // accessing a ref's value while rendering can silently miss updates.
  const [allTypes, setAllTypes] = useState<{ id: string; label: string; fields: string[] }[]>([])
  const typeSearchRef = useRef<HTMLDivElement>(null)
  const typeSearchInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    // First thing on a new release: copy every board aside before any code
    // path that writes one can run. See snapshotBeforeUpgrade.
    const snap = snapshotBeforeUpgrade()
    if (snap) {
      const already = snap.alreadyBackedUp ? ` (${snap.alreadyBackedUp} already backed up by an earlier attempt)` : ''
      const pruned = snap.pruned ? `; pruned ${snap.pruned} key(s) from older backup generations` : ''
      console.info(`[cm-workshop] Backed up ${snap.copied} board(s)${already} before first run of storage v${STORAGE_VERSION}${pruned}`)
    }
    // Boot state comes from localStorage (and ensureCurrentProject writes to
    // it), so this has to run after mount, never during render.
    /* eslint-disable react-hooks/set-state-in-effect -- browser storage boot, see above */
    setProjectId(ensureCurrentProject({ name: SAMPLE_PROJECT_NAME, data: buildSampleModel() }))
    setKinds(loadKinds())
    /* eslint-enable react-hooks/set-state-in-effect */

    // A link that can't be opened (expired blob, storage outage, made by
    // another version) is cleared from the URL and the reason shown, so the
    // user can tell "ask the sender for a new link" from "try again later".
    const failShare = (err: unknown) => {
      clearShareFromUrl()
      setErrorToast(err instanceof Error && err.message ? err.message : 'This share link could not be opened.')
    }
    // A share link takes precedence over the tour, so the two never stack
    readShareFromUrl().then((encoded) => {
      if (!encoded) {
        // First visit only; the ? button reopens it afterwards. Anyone
        // past the tour gets each one-line notice of a changed gesture, one
        // per load, oldest first.
        if (!hasSeenTour()) setShowTour(true)
        else if (!hasSeenNavHint()) setNavHint(true)
        else if (!hasSeenCardsHint()) setCardsHint(true)
        return
      }
      decodeShare(encoded).then(setIncoming).catch(failShare)
    }).catch(failShare)
  }, [])


  const switchProject = useCallback((id: string) => {
    setCurrentProjectId(id)
    setProjectId(id)
  }, [])

  // When a share link's board name matches a project the recipient already
  // has, they most likely opened the same link before. Offer to update that
  // one in place rather than always piling up a "(2)", "(3)", …
  const existingShareTarget = incoming ? findProjectByName(incoming.name) : undefined

  // Bumped on overwrite to force Canvas to remount and reload from storage.
  // Without this, overwriting the project that's already open wouldn't
  // change `projectId`, so Canvas's own load effect would never re-fire —
  // its in-memory board would still be the old one, and the next autosave
  // would silently write it back over the overwrite that just happened.
  const [canvasResetKey, setCanvasResetKey] = useState(0)

  const acceptShare = useCallback((mode: 'new' | 'overwrite' = 'new') => {
    if (!incoming) return
    const data = { nodes: incoming.nodes, edges: incoming.edges }
    if (mode === 'overwrite' && existingShareTarget) {
      const result = replaceProjectFromShare(existingShareTarget.id, data)
      clearShareFromUrl()
      setIncoming(null)
      // Storage refused the overwrite (the banner is already up via
      // STORAGE_FAILED_EVENT): leave the user where they are rather than
      // switching to a board that still holds its old content.
      if (!result.ok) return
      const wasAlreadyOpen = existingShareTarget.id === projectId
      switchProject(existingShareTarget.id)
      if (wasAlreadyOpen) setCanvasResetKey((k) => k + 1)
      return
    }
    const meta = createProjectFromShare(incoming.name, data)
    clearShareFromUrl()
    setIncoming(null)
    switchProject(meta.id)
  }, [incoming, existingShareTarget, projectId, switchProject])

  /**
   * Puts the sample board in front of the tour. It is the first-run project, so
   * usually it is simply there; if it was deleted or renamed, a fresh one is
   * created rather than the tour running against an empty canvas.
   */
  const openTour = useCallback(() => {
    const existing = findProjectByName(SAMPLE_PROJECT_NAME)
    const meta = existing ?? createProjectWithData(SAMPLE_PROJECT_NAME, buildSampleModel())
    if (meta.id !== projectId) switchProject(meta.id)
    setShowTour(true)
  }, [projectId, switchProject])

  const clearBoard = useCallback(() => actionsRef.current?.clearBoard(), [])
  const openKindSettings = useCallback(() => setShowKindSettings(true), [])

  const dismissShare = useCallback(() => {
    clearShareFromUrl()
    setIncoming(null)
  }, [])

  const handleExportImage = useCallback(async () => {
    setShowShareMenu(false)
    setErrorToast(null)
    try {
      await actionsRef.current?.exportImage()
    } catch (err) {
      setErrorToast(err instanceof Error ? err.message : 'Could not export the board as an image.')
    }
  }, [])

  const handleCanvasReady = useCallback((actions: CanvasActions) => {
    actionsRef.current = actions
  }, [])
  const [history, setHistory] = useState({ canUndo: false, canRedo: false })
  const [focusBannerSlot, setFocusBannerSlot] = useState<HTMLDivElement | null>(null)
  const mac = useSyncExternalStore(subscribeNever, isMac, () => true)

  // Canvas reports a board that did not load intact (saving paused) or a save
  // that storage refused (board on screen newer than the stored copy). Either
  // way the user must be told; this is what tells them. An 'ok' for the same
  // project clears it.
  const [saveStatus, setSaveStatus] = useState<{ projectId: string; status: 'load-mismatch' | 'write-failed'; detail?: string } | null>(null)
  const handleSaveStatus = useCallback((s: { projectId: string; status: 'ok' | 'load-mismatch' | 'write-failed'; detail?: string }) => {
    setSaveStatus((prev) => {
      if (s.status === 'ok') {
        // A successful write anywhere means storage has room again, so a
        // write-failed banner clears whichever project it was about; a load
        // mismatch is about one board and clears only for that board.
        if (!prev) return prev
        return prev.status === 'write-failed' || prev.projectId === s.projectId ? null : prev
      }
      return { projectId: s.projectId, status: s.status, detail: s.detail }
    })
  }, [])

  // The floor under every board write, not just Canvas's: projects.ts fires
  // this whenever storage refuses a write, so a failed new project, duplicate,
  // share open, sample board or legacy adoption reaches the same banner.
  useEffect(() => {
    function onStorageFailed(e: Event) {
      const { key, detail } = (e as CustomEvent<StorageFailedDetail>).detail
      const id = key.startsWith('cm-workshop-project-') ? key.slice('cm-workshop-project-'.length) : ''
      console.error(`[cm-workshop] Storage refused a write to ${key}: ${detail}`)
      setSaveStatus({ projectId: id, status: 'write-failed', detail })
    }
    window.addEventListener(STORAGE_FAILED_EVENT, onStorageFailed)
    return () => window.removeEventListener(STORAGE_FAILED_EVENT, onStorageFailed)
  }, [])

  const handleArrangeByReference = useCallback(() => {
    setShowArrangeMenu(false)
    const result = actionsRef.current?.arrangeBoard()
    if (result && (result.cycles.length || result.orphans)) {
      setArrangeNote({ mode: 'reference', ...result })
    }
  }, [])

  const handleArrangeByKind = useCallback(() => {
    setShowArrangeMenu(false)
    const result = actionsRef.current?.arrangeByKind()
    if (result && result.unassigned > 0) {
      setArrangeNote({ mode: 'kind', ...result })
    }
  }, [])

  // Close the Share dropdown on an outside click, same pattern as ProjectMenu.
  // Capture phase: React Flow's pan-to-drag stops a board mousedown from ever
  // bubbling to window, so a bubble-phase listener would miss board clicks.
  useEffect(() => {
    if (!showShareMenu) return
    function onDown(e: MouseEvent) {
      if (!shareMenuRef.current?.contains(e.target as globalThis.Node)) setShowShareMenu(false)
    }
    window.addEventListener('mousedown', onDown, true)
    return () => window.removeEventListener('mousedown', onDown, true)
  }, [showShareMenu])

  // Same pattern for More, which also closes on Esc. Esc stops there, so the
  // board's own Esc handling doesn't also run while More is open.
  useEffect(() => {
    if (!moreOpen) return
    function onDown(e: MouseEvent) {
      if (!moreMenuRef.current?.contains(e.target as globalThis.Node)) setShowMoreMenu(false)
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setShowMoreMenu(false)
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [moreOpen])

  // Measures the bar and asks fitBar what fits. Every width it reads is a
  // natural width (the always-shown items, and the invisible twins of the
  // wordmark, project name and droppable items), so what it hides never
  // changes what it measures. Re-runs when any of them, or the bar, resizes.
  useLayoutEffect(() => {
    const bar = barRef.current
    if (!bar) return
    const px = (v: string) => parseFloat(v) || 0
    const width = (sel: string) => bar.querySelector(sel)?.getBoundingClientRect().width ?? 0
    const outer = (el: Element) => {
      const w = el.getBoundingClientRect().width
      if (el.getAttribute('data-bar-core') === 'bare') return w
      const cs = getComputedStyle(el)
      return w + px(cs.marginLeft) + px(cs.marginRight)
    }
    const measure = () => {
      const cs = getComputedStyle(bar)
      const logo = bar.querySelector('[data-bar-logo]')
      const next = fitBar({
        available: bar.clientWidth - px(cs.paddingLeft) - px(cs.paddingRight),
        gap: px(cs.columnGap),
        core: [...bar.querySelectorAll('[data-bar-core]')].map(outer),
        wordmark: width('[data-measure="wordmark"]') + (logo ? px(getComputedStyle(logo).columnGap) : 0),
        project: width('[data-measure="project"]'),
        projectMin: PROJECT_MIN,
        items: Object.fromEntries(DROP_ORDER.map((id) => [id, width(`[data-measure="${id}"]`)])) as Record<Droppable, number>,
        more: width('[data-measure="more"]'),
      })
      setFit((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
      // Once everything fits, More is gone, and it doesn't reopen by itself later
      if (next.hidden.length === 0) setShowMoreMenu(false)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    bar.querySelectorAll('[data-bar-core], [data-measure]').forEach((el) => observer.observe(el))
    return () => observer.disconnect()
  }, [projectId])

  const closeMore = useCallback(() => setShowMoreMenu(false), [])

  // Same pattern for the Arrange dropdown.
  useEffect(() => {
    if (!showArrangeMenu) return
    function onDown(e: MouseEvent) {
      if (!arrangeMenuRef.current?.contains(e.target as globalThis.Node)) setShowArrangeMenu(false)
    }
    window.addEventListener('mousedown', onDown, true)
    return () => window.removeEventListener('mousedown', onDown, true)
  }, [showArrangeMenu])

  const openTypeSearch = useCallback(() => {
    // Canvas owns the node list, so the toolbar re-reads it fresh each time
    // the box opens rather than trying to keep a live subscription.
    setAllTypes(actionsRef.current?.listContentTypes() ?? [])
    setTypeSearch('')
    setTypeSearchIndex(0)
    setShowTypeSearch(true)
  }, [])

  const closeTypeSearch = useCallback(() => {
    setShowTypeSearch(false)
    setTypeSearch('')
  }, [])

  // A result is either the content type itself matching, or one of its
  // fields matching — Cmd+F takes over Miro's slot for this exact reason,
  // so it needs to cover more than browser find would (field names aren't
  // visible text until a card is expanded, let alone searchable).
  const searchRows = useMemo(() => {
    const q = typeSearch.trim().toLowerCase()
    const rows: ({ nodeId: string; label: string } & (
      | { kind: 'type' }
      | { kind: 'field'; typeLabel: string; fieldName: string }
    ))[] = []
    for (const t of allTypes) {
      if (!q || t.label.toLowerCase().includes(q)) {
        rows.push({ kind: 'type', nodeId: t.id, label: t.label })
      }
      if (!q) continue
      for (const fieldName of t.fields) {
        if (fieldName.toLowerCase().includes(q)) {
          rows.push({ kind: 'field', nodeId: t.id, label: fieldName, typeLabel: t.label, fieldName })
        }
      }
    }
    return rows
  }, [allTypes, typeSearch])

  // Clamped at read time rather than re-synced by an effect: the stored index
  // can point past the end right after a keystroke narrows the list, and this
  // is the only place that matters.
  const activeTypeIndex = Math.min(typeSearchIndex, Math.max(searchRows.length - 1, 0))

  const jumpToType = useCallback((id: string) => {
    actionsRef.current?.jumpToType(id)
    closeTypeSearch()
  }, [closeTypeSearch])

  // Same capture-phase reasoning as the Share dropdown above.
  useEffect(() => {
    if (!showTypeSearch) return
    typeSearchInputRef.current?.focus()
    function onDown(e: MouseEvent) {
      if (!typeSearchRef.current?.contains(e.target as globalThis.Node)) closeTypeSearch()
    }
    window.addEventListener('mousedown', onDown, true)
    return () => window.removeEventListener('mousedown', onDown, true)
  }, [showTypeSearch, closeTypeSearch])

  // Cmd/Ctrl+F opens Find instead of the browser's own find-in-page — Miro
  // takes over the same shortcut for the same reason: field names aren't
  // visible page text (they're only in a card once you've dragged a field
  // onto it), so browser find can't reach them anyway, and a canvas this
  // size is exactly the case where "search everything" earns a dedicated
  // shortcut. Capture phase, so it fires before the browser's own handler.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        openTypeSearch()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [openTypeSearch])

  function handleTypeSearchKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') { closeTypeSearch(); return }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setTypeSearchIndex(Math.min(activeTypeIndex + 1, searchRows.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setTypeSearchIndex(Math.max(activeTypeIndex - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const match = searchRows[activeTypeIndex]
      if (match) jumpToType(match.nodeId)
    }
  }

  function commitAddType() {
    const name = typeName.trim()
    if (name && actionsRef.current) {
      actionsRef.current.addContentType(name)
    }
    setTypeName('')
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (file && actionsRef.current) {
      actionsRef.current.addImageNode(file)
    }
    e.target.value = ''
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    e.stopPropagation()
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'))
    if (file && actionsRef.current) {
      actionsRef.current.addImageNode(file)
    }
  }

  /** Arrange's layouts, in its dropdown or under its heading in More. */
  const arrangeRows = (before?: () => void) => (
    <>
      <MenuRow action="arrange-reference" onClick={() => { before?.(); handleArrangeByReference() }}>
        <Network size={13} className="text-gray-400 mt-0.5 flex-shrink-0" />
        <span>
          By reference
          <span className="block text-xs text-gray-400">Left to right, by what links to what</span>
        </span>
      </MenuRow>
      <MenuRow action="arrange-kind" onClick={() => { before?.(); handleArrangeByKind() }}>
        <Settings size={13} className="text-gray-400 mt-0.5 flex-shrink-0" />
        <span>
          By kind
          <span className="block text-xs text-gray-400">
            Clustered by {kinds.map((k) => k.label).join(' / ')}
          </span>
        </span>
      </MenuRow>
    </>
  )
  /** Share's actions, in its dropdown or under its heading in More. */
  const shareRows = (before?: () => void) => (
    <>
      <MenuRow action="share-link" onClick={() => { before?.(); setShowShareMenu(false); setShowShareModal(true) }}>
        <Share2 size={13} className="text-gray-400 mt-0.5" /> Generate share link
      </MenuRow>
      <MenuRow action="share-png" onClick={() => { before?.(); handleExportImage() }}>
        <ImageDownloadIcon size={13} className="text-gray-400 mt-0.5" /> Export to PNG
      </MenuRow>
    </>
  )

  return (
    <div className="h-screen flex flex-col bg-gray-50" onDragOver={handleDragOver} onDrop={handleDrop}>
      {/* Toolbar. What it can show at its width is decided by fitBar from
          the widths measured in the effect above; see lib/bar-fit. */}
      <div
        ref={barRef}
        className="relative h-16 bg-white border-b border-gray-200 flex flex-nowrap items-center gap-3 px-5 flex-shrink-0 shadow-sm"
        data-testid="main-bar"
      >
        {/* Logo / App name */}
        <div className="flex items-center gap-2 flex-shrink-0" data-bar-logo>
          <div
            className="w-7 h-7 rounded flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
            style={{ backgroundColor: '#1773eb' }}
            data-bar-core
          >
            C
          </div>
          {fit.wordmark && <span className="text-lg font-bold text-gray-900 whitespace-nowrap">CM Workshop</span>}
        </div>

        <div className="w-px h-5 bg-gray-200 mx-1 flex-shrink-0" data-bar-core />

        {projectId && <ProjectMenu projectId={projectId} onSwitch={switchProject} onClearBoard={clearBoard} maxWidth={fit.projectMax} />}

        <div className="w-px h-5 bg-gray-200 mx-1 flex-shrink-0" data-bar-core />

        {/* Pinned: used constantly, so never folded into More */}
        <div className="flex items-center gap-1 flex-shrink-0" data-testid="history-buttons" data-bar-core>
          <button
            className={HISTORY_BUTTON_CLASS}
            onClick={() => actionsRef.current?.undo()}
            disabled={!history.canUndo}
            title={`Undo ${mac ? '⌘Z' : 'Ctrl+Z'}`}
            aria-label="Undo"
            aria-keyshortcuts={mac ? 'Meta+Z' : 'Control+Z'}
          >
            <Undo2 size={18} />
          </button>
          <button
            className={HISTORY_BUTTON_CLASS}
            onClick={() => actionsRef.current?.redo()}
            disabled={!history.canRedo}
            title={`Redo ${mac ? '⇧⌘Z' : 'Ctrl+Shift+Z'}`}
            aria-label="Redo"
            aria-keyshortcuts={mac ? 'Shift+Meta+Z' : 'Control+Shift+Z'}
          >
            <Redo2 size={18} />
          </button>
        </div>

        {/* Add Content Type */}
        <div className="flex items-center gap-1.5 flex-shrink-0" data-tour="add-type" data-bar-core>
          <PlusSquare size={14} className="text-gray-400 flex-shrink-0" />
          <input
            type="text"
            className="border border-gray-300 rounded-lg px-3 py-1.5 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 w-44 transition-colors text-gray-900 placeholder-gray-400"
            placeholder="New content type…"
            value={typeName}
            onChange={(e) => setTypeName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitAddType()
              if (e.key === 'Escape') setTypeName('')
            }}
          />
          <button
            className="text-base px-3 py-1.5 rounded-lg font-medium transition-colors"
            style={{
              backgroundColor: typeName.trim() ? '#1773eb' : '#d1d5db',
              color: typeName.trim() ? '#ffffff' : '#9ca3af',
              cursor: typeName.trim() ? 'pointer' : 'default',
            }}
            onClick={commitAddType}
            disabled={!typeName.trim()}
          >
            Add
          </button>
        </div>

        {/* Find a content type */}
        <div className="relative flex-shrink-0" ref={typeSearchRef} data-tour="find-type" data-bar-core>
          {showTypeSearch ? (
            <div className="border border-blue-400 rounded-lg px-2.5 py-1.5 w-56 flex items-center gap-1.5">
              <Search size={13} className="text-gray-400 flex-shrink-0" />
              <input
                ref={typeSearchInputRef}
                type="text"
                className="flex-1 outline-none text-base text-gray-900 placeholder-gray-400 min-w-0"
                placeholder="Find a content type or field…"
                value={typeSearch}
                onChange={(e) => setTypeSearch(e.target.value)}
                onKeyDown={handleTypeSearchKeyDown}
              />
            </div>
          ) : (
            <button
              className="flex items-center gap-1.5 text-base font-medium text-gray-600 hover:text-blue-700 hover:bg-blue-50 px-3 py-1.5 rounded-lg transition-colors border border-gray-300 hover:border-blue-300"
              onClick={openTypeSearch}
              title="Find a content type or field (⌘F)"
            >
              <Search size={14} />
              Find
            </button>
          )}

          {showTypeSearch && (
            <div className="absolute left-0 top-full mt-1 w-64 bg-white border border-gray-200 rounded-xl shadow-xl z-50 py-1.5 max-h-72 overflow-y-auto">
              {searchRows.length === 0 ? (
                <p className="px-3 py-2 text-sm text-gray-400">
                  {allTypes.length === 0 ? 'No content types on this board yet.' : 'No match.'}
                </p>
              ) : (
                searchRows.map((row, i) => (
                  <button
                    key={`${row.kind}-${row.nodeId}-${row.label}-${i}`}
                    className={`w-full flex items-center px-3 py-1.5 text-sm text-left truncate transition-colors ${
                      i === activeTypeIndex ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'
                    }`}
                    onMouseEnter={() => setTypeSearchIndex(i)}
                    // jumpToType is the same useCallback-wrapped
                    // actionsRef.current?.X() pattern used safely elsewhere
                    // in this file (addSticky, clearBoard, etc. below) and
                    // never reads the ref during render either way.
                    // Confirmed by testing: the warning tracks with
                    // searchRows' richer (union) item type, not with any
                    // identifier name or actual ref access — it disappears
                    // if the mapped item reverts to a plain {id, label}
                    // shape. False positive, suppressed below.
                    // eslint-disable-next-line react-hooks/refs
                    onClick={() => jumpToType(row.nodeId)}
                  >
                    {row.kind === 'type' ? (
                      row.label
                    ) : (
                      <span className="truncate">
                        <span className="text-gray-400">{row.typeLabel}.</span>
                        {row.fieldName}
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {!fit.hidden.includes('arrange') && (
          <div className="relative flex-shrink-0" ref={arrangeMenuRef}>
            <button
              className={BAR_ITEM_CLASS.arrange}
              onClick={() => setShowArrangeMenu((v) => !v)}
              data-tour="arrange"
              title="Lay out the board automatically"
            >
              <BarItemFace id="arrange" />
            </button>
            {showArrangeMenu && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-white border border-gray-200 rounded-xl shadow-xl z-50 py-1.5">
                {arrangeRows()}
              </div>
            )}
          </div>
        )}

        {!fit.hidden.includes('share') && (
          <div className="relative flex-shrink-0" ref={shareMenuRef}>
            <button
              className={BAR_ITEM_CLASS.share}
              onClick={() => setShowShareMenu((v) => !v)}
              data-tour="share"
              title="Share this board"
            >
              <BarItemFace id="share" />
            </button>
            {showShareMenu && (
              <div className="absolute left-0 top-full mt-1 w-56 bg-white border border-gray-200 rounded-xl shadow-xl z-50 py-1.5">
                {shareRows()}
              </div>
            )}
          </div>
        )}

        {!fit.hidden.includes('kinds') && (
          <button
            data-tour="kinds"
            className={BAR_ITEM_CLASS.kinds}
            onClick={() => setShowKindSettings(true)}
            title="Configure content type kinds"
          >
            <BarItemFace id="kinds" />
          </button>
        )}

        {!fit.hidden.includes('import') && (
          <button
            data-tour="import"
            className={BAR_ITEM_CLASS.import}
            onClick={() => setShowCfImport(true)}
          >
            <BarItemFace id="import" />
          </button>
        )}

        {/* Export to Contentful */}
        <button
          data-tour="export"
          className="flex items-center gap-1.5 text-base font-semibold text-white px-3 py-1.5 rounded-lg transition-opacity hover:opacity-90 border border-gray-300 whitespace-nowrap flex-shrink-0"
          style={{ backgroundColor: '#1773eb' }}
          onClick={() => setShowCfExport(true)}
          data-bar-core
        >
          <UploadCloud size={14} />
          To Contentful
        </button>

        {fit.hidden.length > 0 && (
          <div className="relative flex-shrink-0" ref={moreMenuRef}>
            <button
              className={BAR_ITEM_CLASS.more}
              onClick={() => setShowMoreMenu(!moreOpen)}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              data-tour="more"
              data-more-holds={fit.hidden.join(' ')}
              title="Actions that don't fit the bar at this width"
            >
              <BarItemFace id="more" />
            </button>
            {moreOpen && (
              <div
                className="absolute right-0 top-full mt-1 w-64 max-h-[calc(100vh-5rem)] overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-xl z-50 py-1.5"
                role="menu"
                data-testid="more-menu"
              >
                {MORE_SECTIONS.filter((id) => fit.hidden.includes(id)).map((id) => (
                  <div key={id} data-tour={id} className="py-0.5 border-t border-gray-100 first:border-t-0">
                    <p className="px-3 pt-1 pb-0.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400">{BAR_ITEM_LABEL[id]}</p>
                    {id === 'arrange' && arrangeRows(closeMore)}
                    {id === 'share' && shareRows(closeMore)}
                    {id === 'kinds' && (
                      <MenuRow action="kinds" onClick={() => { closeMore(); setShowKindSettings(true) }}>
                        <Settings size={13} className="text-gray-400" /> Configure kinds…
                      </MenuRow>
                    )}
                    {id === 'import' && (
                      <MenuRow action="import" onClick={() => { closeMore(); setShowCfImport(true) }}>
                        <DownloadCloud size={13} className="text-gray-400" /> Import from Contentful…
                      </MenuRow>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <button
          className="ml-auto flex items-center justify-center w-9 h-9 rounded-full text-gray-500 hover:text-blue-700 hover:bg-blue-50 transition-colors flex-shrink-0"
          onClick={openTour}
          title="Help and tour"
          aria-label="Help and tour"
          data-bar-core="bare"
        >
          <HelpCircle size={20} />
        </button>

        {/* Natural widths for fitBar, laid out but never shown */}
        <div aria-hidden className="absolute left-0 top-0 w-0 h-0 overflow-hidden invisible flex">
          <span data-measure="wordmark" className="text-lg font-bold whitespace-nowrap flex-shrink-0">CM Workshop</span>
          {[...DROP_ORDER, 'more' as const].map((id) => (
            <span key={id} data-measure={id} className={`${BAR_ITEM_CLASS[id]} flex-shrink-0`}>
              <BarItemFace id={id} />
            </span>
          ))}
        </div>
      </div>

      {/* Bottom-right notices stack upward so none covers another */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end gap-2">
      {navHint && !showTour && (
        <div
          role="status"
          className="flex items-start gap-3 max-w-sm bg-blue-50 border border-blue-200 text-blue-900 text-sm rounded-lg px-3 py-2 shadow-lg"
        >
          <span>
            <span className="font-semibold">Moving around has changed.</span> Scroll to move the board,
            drag to select, pinch or ⌘-scroll to zoom. Hold Space and drag to pan.
          </span>
          <button className="text-blue-400 hover:text-blue-700 mt-0.5" onClick={dismissNavHint} title="Got it">
            <X size={13} />
          </button>
        </div>
      )}
      {cardsHint && !showTour && (
        <div
          role="status"
          className="flex items-start gap-3 max-w-sm bg-blue-50 border border-blue-200 text-blue-900 text-sm rounded-lg px-3 py-2 shadow-lg"
        >
          <span>
            <span className="font-semibold">Cards changed.</span> Drag a card anywhere to move it, or use ⋮⋮ to
            reorder fields. Click → on a reference field to trace it. <em>Referenced by</em> is in the toolbar.
            While comparing, ⌘- or Shift-click another type to add it.
          </span>
          <button className="text-blue-400 hover:text-blue-700 mt-0.5" onClick={dismissCardsHint} title="Got it">
            <X size={13} />
          </button>
        </div>
      )}

      {errorToast && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-sm rounded-lg px-3 py-2 shadow-lg">
          {errorToast}
          <button className="text-red-400 hover:text-red-600" onClick={() => setErrorToast(null)}>
            <X size={13} />
          </button>
        </div>
      )}
      </div>

      {incoming && (
        <ShareOpenPrompt
          name={incoming.name}
          typeCount={incoming.nodes.filter((n) => (n as { type?: string }).type === 'contentType').length}
          stickyCount={incoming.nodes.filter((n) => (n as { type?: string }).type === 'sticky').length}
          existingProjectName={existingShareTarget?.name}
          onOpenAsNew={() => acceptShare('new')}
          onOverwrite={existingShareTarget ? () => acceptShare('overwrite') : undefined}
          onDismiss={dismissShare}
        />
      )}

      {showShareModal && projectId && (
        <ShareModal projectId={projectId} onClose={() => setShowShareModal(false)} />
      )}

      {/* What the arrange found. Circular references are usually intentional
          (Page <-> Section), so this is information rather than a warning. */}
      {arrangeNote && (
        <div className="fixed bottom-4 right-4 z-40 w-80 bg-white border border-gray-200 rounded-xl shadow-xl p-4">
          <button
            className="absolute top-3 right-3 text-gray-300 hover:text-gray-600 transition-colors"
            onClick={() => setArrangeNote(null)}
          >
            <X size={13} />
          </button>
          <p className="text-xs font-bold text-gray-900 mb-2 pr-5">Arranged</p>

          {arrangeNote.mode === 'reference' ? (
            <>
              {arrangeNote.cycles.length > 0 && (
                <div className="mb-2">
                  <p className="text-[11px] text-gray-600 mb-1">
                    {arrangeNote.cycles.length} circular reference
                    {arrangeNote.cycles.length === 1 ? '' : 's'}, drawn dashed:
                  </p>
                  <ul className="space-y-0.5">
                    {arrangeNote.cycles.slice(0, 5).map((path, i) => (
                      <li key={i} className="text-[11px] text-gray-500 font-mono break-words">
                        {path.join(' \u2192 ')}
                      </li>
                    ))}
                  </ul>
                  {arrangeNote.cycles.length > 5 && (
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      and {arrangeNote.cycles.length - 5} more
                    </p>
                  )}
                </div>
              )}

              {arrangeNote.orphans > 0 && (
                <p className="text-[11px] text-gray-600">
                  {arrangeNote.orphans} type{arrangeNote.orphans === 1 ? '' : 's'} with no references
                  either way, grouped below.
                </p>
              )}
            </>
          ) : (
            <p className="text-[11px] text-gray-600">
              {arrangeNote.unassigned} type{arrangeNote.unassigned === 1 ? '' : 's'} with no kind
              set, or a kind no longer in the list, grouped in their own cluster at the end.
            </p>
          )}
        </div>
      )}

      {showTour && <TourGuide onClose={() => setShowTour(false)} />}

      {showKindSettings && (
        <KindSettingsModal
          kinds={kinds}
          onChange={setKinds}
          onClose={() => setShowKindSettings(false)}
        />
      )}

      {showCfImport && (
        <ContentfulImportModal
          projectId={projectId}
          onImport={(types) => actionsRef.current?.importContentTypes(types)}
          onClose={() => setShowCfImport(false)}
        />
      )}

      {showCfExport && (
        <ContentfulExportModal
          projectId={projectId}
          getExportData={() => actionsRef.current?.getExportData() ?? { nodes: [], edges: [] }}
          onClose={() => setShowCfExport(false)}
        />
      )}

      {/* Main area: canvas fills the full width; the field library floats
          over its top-left corner rather than sitting in its own column.
          A same-height sidebar column would claim that height in the
          layout even once its own content stopped filling it — dead space
          belonging to neither panel, unreachable by canvas drags/clicks
          but with nothing visible there either. Every other panel in this
          app (Share, Arrange, trace/compare, etc.) already overlays the
          canvas this same way. */}
      <div className="flex-1 relative overflow-hidden">
        <div className="absolute inset-0" data-tour="canvas">
          {projectId && (
            <Canvas
              key={canvasResetKey}
              projectId={projectId}
              kinds={kinds}
              onReady={handleCanvasReady}
              onSaveStatus={handleSaveStatus}
              onEditKinds={openKindSettings}
              onHistoryChange={setHistory}
              bannerSlot={focusBannerSlot}
            />
          )}
        </div>
        {/* Banners over the board, top centre: the save banner first, since a
            failed save matters most, then Canvas's Focus banner in the slot */}
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-xl flex flex-col items-center gap-2 pointer-events-none">
          {/* A write failure is about storage, so it shows whichever project it
              hit; a load mismatch is about one board, so only while it is open. */}
          {saveStatus && (saveStatus.status === 'write-failed' || saveStatus.projectId === projectId) && (
            <SaveStatusBanner status={saveStatus.status} detail={saveStatus.detail} />
          )}
          <div ref={setFocusBannerSlot} className="flex justify-center" data-testid="focus-banner-slot" />
        </div>
        <div data-tour="field-library" className="absolute top-0 left-0 z-20">
          <FieldLibrary
            onAddSticky={() => actionsRef.current?.addSticky()}
            onUploadImage={() => fileInputRef.current?.click()}
            onPullTool={(kind, at) => actionsRef.current?.pullTool(kind, at)}
          />
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleFileChange}
        />
      </div>
    </div>
  )
}

/** The project name's width before the bar needs it to shrink. */
const PROJECT_MAX = 220
/** The project name never shrinks below this. */
const PROJECT_MIN = 120

/** The same 36 px square as the ? button; faded rather than hidden when there is nothing to do, so the bar does not shift. */
const HISTORY_BUTTON_CLASS = 'flex items-center justify-center w-9 h-9 rounded-lg border border-gray-300 text-gray-600 transition-colors enabled:hover:text-blue-700 enabled:hover:bg-blue-50 enabled:hover:border-blue-300 disabled:opacity-40'
/** The platform never changes while the page is open, so there is nothing to subscribe to. */
const subscribeNever = () => () => {}

const BAR_ITEM_BASE = 'flex items-center gap-1.5 text-base px-3 py-1.5 rounded-lg transition-colors border whitespace-nowrap'
const BAR_ITEM_PLAIN = `${BAR_ITEM_BASE} hover:text-blue-700 hover:bg-blue-50 border-gray-300 hover:border-blue-300`
/** Shared by each bar item and its measuring twin, so both are the same width. */
const BAR_ITEM_CLASS: Record<Droppable | 'more', string> = {
  arrange: `${BAR_ITEM_PLAIN} font-semibold text-gray-800`,
  share: `${BAR_ITEM_PLAIN} font-medium text-gray-600`,
  kinds: `${BAR_ITEM_PLAIN} font-medium text-gray-600`,
  import: `${BAR_ITEM_PLAIN} font-medium text-gray-800`,
  more: `${BAR_ITEM_BASE} font-medium text-blue-700 bg-blue-50 border-blue-200 hover:bg-blue-100`,
}
const BAR_ITEM_LABEL: Record<Droppable | 'more', string> = {
  arrange: 'Arrange', share: 'Share', kinds: 'Kinds', import: 'Import', more: 'More',
}
/** More lists what it holds in the order the bar shows it. */
const MORE_SECTIONS: Droppable[] = ['arrange', 'share', 'kinds', 'import']

function BarItemFace({ id }: { id: Droppable | 'more' }) {
  const icon = {
    arrange: <Network size={15} />,
    share: <Share2 size={14} />,
    kinds: <Settings size={14} />,
    import: <DownloadCloud size={14} />,
    more: null,
  }[id]
  const chevron = id === 'arrange' || id === 'share' || id === 'more'
  return (
    <>
      {icon}
      {BAR_ITEM_LABEL[id]}
      {chevron && <ChevronDown size={12} className={id === 'more' ? 'text-blue-400' : 'text-gray-400'} />}
    </>
  )
}

function MenuRow({ action, onClick, children }: { action: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      role="menuitem"
      data-action={action}
      className="w-full flex items-start gap-2 px-3 py-1.5 text-sm text-left text-gray-700 hover:bg-gray-50 transition-colors"
      onClick={onClick}
    >
      {children}
    </button>
  )
}
