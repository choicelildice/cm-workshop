'use client'

import { useState } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { Columns2, Copy, Palette, Trash2, Check } from 'lucide-react'
import type { ContentTypeKind, KindDef } from '@/lib/field-type-meta'

interface Props {
  /** Everything selected: cards, stickies, images. */
  nodeIds: string[]
  /** The content types among them. */
  typeIds: string[]
  kinds: KindDef[]
  onCompare: (a: string, b: string) => void
  onSetKind: (ids: string[], kind?: ContentTypeKind) => void
  onDuplicate: (ids: string[]) => void
  onDelete: () => void
}

/**
 * What you can do with a selection, floating above it, Miro-style. Shown for
 * anything selected, one card included: a card's header still carries these
 * actions on hover, but the toolbar is the first place a new user sees them.
 * It appears on a plain header click too, since that selects the card while
 * it traces; that is how Miro behaves and it keeps one rule for any count.
 *
 * React Flow's NodeToolbar positions over the union of the nodes and stays
 * screen-sized while the board zooms.
 */
export default function SelectionToolbar({ nodeIds, typeIds, kinds, onCompare, onSetKind, onDuplicate, onDelete }: Props) {
  const [kindOpen, setKindOpen] = useState(false)
  const visible = nodeIds.length >= 1
  // Closes with the selection it was opened for
  const selectionKey = nodeIds.join(',')
  const [openedFor, setOpenedFor] = useState(selectionKey)
  const showKinds = kindOpen && openedFor === selectionKey

  const button = 'flex items-center gap-1 px-2 py-1 rounded text-[11px] text-gray-700 hover:bg-gray-100 transition-colors'

  return (
    <NodeToolbar
      nodeId={nodeIds}
      isVisible={visible}
      position={Position.Top}
      offset={12}
      className="nodrag"
      data-testid="selection-toolbar"
    >
      <div className="relative flex items-center gap-0.5 bg-white border border-gray-200 rounded-lg shadow-xl px-1 py-0.5">
        {typeIds.length === 2 && (
          <button className={button} onClick={() => onCompare(typeIds[0], typeIds[1])} title="Compare these two content types">
            <Columns2 size={13} /> Compare
          </button>
        )}
        {typeIds.length >= 1 && (
          <>
            <button
              className={button}
              onClick={() => { setOpenedFor(selectionKey); setKindOpen((v) => !v) }}
              title="Set the kind of every selected content type"
            >
              <Palette size={13} /> Kind
            </button>
            <button className={button} onClick={() => onDuplicate(typeIds)} title="Duplicate the selected content types">
              <Copy size={13} /> Duplicate
            </button>
          </>
        )}
        <button className={`${button} hover:bg-red-50 hover:text-red-600`} onClick={onDelete} title="Delete the selection (Backspace)">
          <Trash2 size={13} /> Delete
        </button>

        {showKinds && (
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
                <Check size={11} className="text-transparent flex-shrink-0" />
              </button>
            </div>
          </div>
        )}
      </div>
    </NodeToolbar>
  )
}
