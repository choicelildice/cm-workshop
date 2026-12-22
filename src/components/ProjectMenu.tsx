'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, Copy, DownloadCloud, Eraser, FolderOpen, Pencil, Plus, Trash2 } from 'lucide-react'
import {
  createProject,
  deleteProject,
  duplicateProject,
  listProjects,
  renameProject,
  type ProjectMeta,
} from '@/lib/projects'
import { downloadAllBoards } from '@/lib/download-boards'

interface Props {
  projectId: string
  onSwitch: (id: string) => void
  /** Empties the open board; one undo step brings it back. */
  onClearBoard: () => void
  /** The widest the project name may be; the bar narrows it when short of room. */
  maxWidth?: number
}

export default function ProjectMenu({ projectId, onSwitch, onClearBoard, maxWidth = 220 }: Props) {
  const [open, setOpen] = useState(false)
  const [projects, setProjects] = useState<ProjectMeta[]>([])
  const [renaming, setRenaming] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  /** Which destructive action is asking for confirmation, if any. */
  const [confirming, setConfirming] = useState<'clear' | 'delete' | null>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const renameInputRef = useRef<HTMLInputElement>(null)

  const refresh = () => setProjects(listProjects())
  // Every way the menu opens or closes goes through here, so a confirm never
  // outlives the menu it was asked in.
  const setMenuOpen = (next: boolean) => {
    setOpen(next)
    setConfirming(null)
  }

  // From localStorage after mount, not during render: this menu is in the
  // server-rendered toolbar, so a render-time read would mismatch on hydration
  // eslint-disable-next-line react-hooks/set-state-in-effect -- browser storage, see above
  useEffect(refresh, [projectId])

  // Close on an outside click or Esc. Capture phase, not bubble: React Flow's
  // own pan-to-drag (d3-zoom) calls stopImmediatePropagation on a mousedown
  // that lands on the board, so a bubble-phase window listener never sees
  // clicks there. Esc stops there too, so the board's own Esc handling
  // doesn't also run while the menu is open.
  useEffect(() => {
    if (!open) return
    function onDown(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as globalThis.Node)) {
        setOpen(false)
        setConfirming(null)
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      setConfirming(null)
    }
    window.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  useEffect(() => {
    if (renaming) renameInputRef.current?.select()
  }, [renaming])

  const current = projects.find((p) => p.id === projectId)
  const currentName = current?.name ?? 'Untitled'

  function handleNew() {
    const meta = createProject(`Untitled ${projects.length + 1}`)
    refresh()
    setMenuOpen(false)
    onSwitch(meta.id)
    // Straight into renaming, so naming a fresh project doesn't require
    // closing the dropdown, reopening it, and clicking Rename. The draft
    // starts empty rather than pre-filled with "Untitled N", so typing a
    // name doesn't require selecting and clearing it first. Leaving the
    // field blank — Enter, Escape, or clicking away — commits nothing
    // (see commitRename), so the project keeps the "Untitled N" it was
    // created with.
    setNameDraft('')
    setRenaming(true)
  }

  function handleDuplicate() {
    const meta = duplicateProject(projectId, `${currentName} copy`)
    refresh()
    setMenuOpen(false)
    if (meta) onSwitch(meta.id)
  }

  function startRename() {
    setNameDraft(currentName)
    setRenaming(true)
  }

  function commitRename() {
    // renameProject no-ops on an empty/whitespace name, so leaving the
    // draft blank (Enter, Escape, clicking away, all route here via onBlur
    // or the handlers below) keeps whatever name the project already has —
    // "Untitled N" for a freshly created one.
    renameProject(projectId, nameDraft)
    setRenaming(false)
    refresh()
  }

  function handleClear() {
    onClearBoard()
    setMenuOpen(false)
  }

  function handleDelete() {
    const remaining = projects.filter((p) => p.id !== projectId)
    deleteProject(projectId)
    refresh()
    setMenuOpen(false)
    // Always leave a project open: fall back to the next one, or a fresh board
    onSwitch(remaining[0]?.id ?? createProject('Untitled').id)
  }

  return (
    <div className="relative" ref={wrapRef}>
      {renaming ? (
        <input
          ref={renameInputRef}
          className="border border-blue-400 rounded-lg px-2.5 py-1.5 text-base outline-none focus:ring-2 focus:ring-blue-100 w-48 text-gray-900 placeholder-gray-400"
          placeholder={currentName}
          value={nameDraft}
          onChange={(e) => setNameDraft(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRename()
            if (e.key === 'Escape') setRenaming(false)
          }}
        />
      ) : (
        <button
          className={`${NAME_CLASS} text-gray-800 hover:bg-gray-100 transition-colors`}
          style={{ maxWidth }}
          onClick={() => setMenuOpen(!open)}
          title="Switch project"
        >
          <NameFace name={currentName} />
        </button>
      )}
      {/* The name's natural width, for the bar to measure */}
      <span aria-hidden className={`${NAME_CLASS} absolute left-0 top-0 invisible pointer-events-none max-w-[220px]`} data-measure="project">
        <NameFace name={currentName} />
      </span>

      {open && (
        <div className="absolute left-0 top-full mt-1 w-72 bg-white border border-gray-200 rounded-xl shadow-xl z-50 py-1.5">
          <p className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
            Projects
          </p>

          <div className="max-h-64 overflow-y-auto">
            {projects.map((p) => (
              <button
                key={p.id}
                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-left hover:bg-gray-50 transition-colors"
                onClick={() => {
                  setMenuOpen(false)
                  if (p.id !== projectId) onSwitch(p.id)
                }}
              >
                {p.id === projectId ? (
                  <Check size={13} className="text-blue-600 flex-shrink-0" />
                ) : (
                  <span className="w-[13px] flex-shrink-0" />
                )}
                <span className="flex-1 truncate text-gray-800">{p.name}</span>
                <span className="text-[10px] text-gray-400 flex-shrink-0">
                  {new Date(p.updatedAt).toLocaleDateString()}
                </span>
              </button>
            ))}
          </div>

          <div className="border-t border-gray-100 mt-1 pt-1">
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
              onClick={handleNew}
            >
              <Plus size={13} className="text-gray-400" /> New project
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
              onClick={() => { setMenuOpen(false); startRename() }}
            >
              <Pencil size={13} className="text-gray-400" /> Rename
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
              onClick={handleDuplicate}
            >
              <Copy size={13} className="text-gray-400" /> Duplicate
            </button>
            <button
              className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 transition-colors"
              onClick={() => { setMenuOpen(false); downloadAllBoards() }}
              title="Save every project and its board to a JSON file. Images are not included."
            >
              <DownloadCloud size={13} className="text-gray-400" /> Download all boards
            </button>

            {confirming === 'clear' ? (
              <Confirm
                question={<>Clear everything on &ldquo;{currentName}&rdquo;? Undo brings it back.</>}
                action="Yes, clear"
                onConfirm={handleClear}
                onCancel={() => setConfirming(null)}
              />
            ) : (
              <button
                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-red-500 hover:bg-red-50 transition-colors"
                onClick={() => setConfirming('clear')}
                title="Remove every card, sticky, image and arrow from this board"
              >
                <Eraser size={13} /> Clear board…
              </button>
            )}
            {confirming === 'delete' ? (
              <Confirm
                question={<>Delete &ldquo;{currentName}&rdquo;?</>}
                action="Delete"
                onConfirm={handleDelete}
                onCancel={() => setConfirming(null)}
              />
            ) : (
              <button
                className="w-full flex items-center gap-2 px-3 py-1.5 text-sm text-red-500 hover:bg-red-50 transition-colors"
                onClick={() => setConfirming('delete')}
              >
                <Trash2 size={13} /> Delete project
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Confirm({ question, action, onConfirm, onCancel }: { question: ReactNode; action: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="mx-2 my-1 bg-red-50 border border-red-200 rounded-lg px-2 py-1.5" role="alertdialog">
      <p className="text-[11px] text-red-700 font-medium mb-1">{question}</p>
      <div className="flex items-center gap-2">
        <button
          className="text-[11px] px-2 py-0.5 bg-red-600 text-white rounded hover:bg-red-700 transition-colors font-medium"
          onClick={onConfirm}
        >
          {action}
        </button>
        <button
          className="text-[11px] text-gray-600 hover:text-gray-900 transition-colors"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

const NAME_CLASS = 'flex items-center gap-1.5 text-base font-semibold px-2.5 py-1.5 rounded-lg whitespace-nowrap'

function NameFace({ name }: { name: string }) {
  return (
    <>
      <FolderOpen size={15} className="text-gray-400 flex-shrink-0" />
      <span className="truncate">{name}</span>
      <ChevronDown size={14} className="text-gray-400 flex-shrink-0" />
    </>
  )
}
