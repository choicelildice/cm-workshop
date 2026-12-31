'use client'

import { useState } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { ArrowLeftToLine, Columns2, Copy, Focus, Palette, Settings, Trash2, GalleryVertical, Scissors } from 'lucide-react'
import type { ContentTypeKind, KindDef } from '@/lib/field-type-meta'

interface Props {
  /** Everything selected: cards, stickies, images. */
  nodeIds: string[]
  /** The content types among them. */
  typeIds: string[]
  /** The images among them. */
  imageIds: string[]
  /** The images among them that were made by sewing. */
  sewnIds: string[]
  kinds: KindDef[]
  /** Two or more types open the comparison matrix. */
  onCompare: (typeIds: string[]) => void
  /** Fades every other content type until Show all, replacing any focus already on. */
  onFocus: (typeIds: string[]) => void
  /** The type whose incoming references are being shown, if any. */
  referencedById: string | null
  /** For exactly one type: show (or stop showing) everything that references it. */
  onReferencedBy: (typeId: string) => void
  onSetKind: (ids: string[], kind?: ContentTypeKind) => void
  /** Opens the Kinds settings, to rename, recolour, add or remove kinds. */
  onEditKinds?: () => void
  onDuplicate: (ids: string[]) => void
  onDelete: () => void
  /** Join two or more selected screenshots into one tall image. */
  onSew: (imageIds: string[]) => void
  /** Put a sewn image's original screenshots back. */
  onUnsew: (imageId: string) => void
}

/**
 * What you can do with a selection, floating above it, Miro-style. Shown for
 * anything selected, one card included: a card's header still carries some of
 * these actions on hover, but the toolbar is the first place a new user sees
 * them, and the only place for Referenced by and Compare.
 *
 * React Flow's NodeToolbar positions over the union of the nodes and stays
 * screen-sized while the board zooms.
 */
export default function SelectionToolbar({ nodeIds, typeIds, imageIds, sewnIds, kinds, onCompare, onFocus, referencedById, onReferencedBy, onSetKind, onEditKinds, onDuplicate, onDelete, onSew, onUnsew }: Props) {
  // Canvas keys this component on the selection, so the menu state starts
  // closed for every new selection without any bookkeeping here.
  const [kindOpen, setKindOpen] = useState(false)
  const visible = nodeIds.length >= 1

  const button = 'flex items-center gap-1 px-2 py-1 rounded text-[11px] text-gray-700 hover:bg-gray-100 transition-colors'

  return (
    <NodeToolbar
      nodeId={nodeIds}
      isVisible={visible}
      position={Position.Top}
      offset={12}
      className="nodrag select-none"
      data-testid="selection-toolbar"
      // React Flow zooms on a double-click anywhere inside it, and the toolbar
      // is drawn inside it. Stopped on the way down, since React's own
      // listeners run at the root, after React Flow's.
      onDoubleClickCapture={(e) => e.stopPropagation()}
    >
      <div className="relative flex items-center gap-0.5 bg-white border border-gray-200 rounded-lg shadow-xl px-1 py-0.5">
        {typeIds.length === 1 && (
          <button
            className={`${button} ${referencedById === typeIds[0] ? 'bg-blue-50 text-blue-700' : ''}`}
            onClick={() => onReferencedBy(typeIds[0])}
            aria-pressed={referencedById === typeIds[0]}
            title="Show every content type that references this one"
          >
            <ArrowLeftToLine size={13} /> Referenced by
          </button>
        )}
        {typeIds.length >= 2 && (
          <button className={button} onClick={() => onCompare(typeIds)} title={`Compare these ${typeIds.length} content types side by side`}>
            <Columns2 size={13} /> Compare
          </button>
        )}
        {typeIds.length >= 1 && (
          <>
            <button
              className={button}
              onClick={() => onFocus(typeIds)}
              title={typeIds.length === 1 ? 'Fade every other content type' : `Fade every content type but these ${typeIds.length}`}
            >
              <Focus size={13} /> Focus
            </button>
            <button
              className={button}
              onClick={() => setKindOpen((v) => !v)}
              title="Set the kind of every selected content type"
            >
              <Palette size={13} /> Kind
            </button>
            <button className={button} onClick={() => onDuplicate(typeIds)} title="Duplicate the selected content types">
              <Copy size={13} /> Duplicate
            </button>
          </>
        )}
        {imageIds.length >= 2 && (
          <button className={button} onClick={() => onSew(imageIds)} title="Join these screenshots into one tall image">
            <GalleryVertical size={13} /> Sew
          </button>
        )}
        {sewnIds.length === 1 && imageIds.length === 1 && (
          <button className={button} onClick={() => onUnsew(sewnIds[0])} title="Put the original screenshots back">
            <Scissors size={13} /> Unsew
          </button>
        )}
        <button className={`${button} hover:bg-red-50 hover:text-red-600`} onClick={onDelete} title="Delete the selection (Backspace)">
          <Trash2 size={13} /> Delete
        </button>

        {kindOpen && (
          <div className="absolute top-full left-0 mt-1 z-50 bg-white border border-gray-200 rounded-lg shadow-xl py-1" style={{ width: 132 }}>
            {kinds.map((k) => (
              <button
                key={k.id}
                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-gray-50 transition-colors"
                onClick={() => { onSetKind(typeIds, k.id); setKindOpen(false) }}
              >
                <span className="flex-shrink-0 rounded" style={{ backgroundColor: k.color, width: 14, height: 14 }} />
                <span className="flex-1 text-gray-800">{k.label}</span>
              </button>
            ))}
            <div className="border-t border-gray-100 mt-1 pt-1">
              <button
                className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left hover:bg-gray-50 transition-colors"
                onClick={() => { onSetKind(typeIds, undefined); setKindOpen(false) }}
              >
                <span className="flex-shrink-0 rounded border border-gray-200" style={{ backgroundColor: '#0f1042', width: 14, height: 14 }} />
                <span className="flex-1 text-gray-500">None</span>
              </button>
            </div>
            {onEditKinds && (
              <div className="border-t border-gray-100 mt-1 pt-1">
                <button
                  className="w-full flex items-center gap-2 px-2 py-1.5 text-xs text-left text-gray-600 hover:bg-gray-50 transition-colors"
                  onClick={() => { setKindOpen(false); onEditKinds() }}
                  title="Rename, recolour, add or remove kinds"
                >
                  <Settings size={14} className="flex-shrink-0 text-gray-400" />
                  <span className="flex-1">Edit kinds…</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </NodeToolbar>
  )
}
