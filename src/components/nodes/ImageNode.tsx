'use client'

import { useState } from 'react'
import { NodeProps, Handle, Position } from '@xyflow/react'
import { Trash2, Scissors } from 'lucide-react'
import { ImageNodeData } from '@/lib/types'

/** Board-space width of an image card; the placement ghost scales this by zoom. */
export const IMAGE_NODE_WIDTH = 320

export default function ImageNode({ id, data: rawData, selected }: NodeProps) {
  const data = rawData as unknown as ImageNodeData
  const [hovered, setHovered] = useState(false)

  return (
    <div
      className="relative rounded-lg overflow-hidden border shadow-md bg-white"
      style={{
        width: IMAGE_NODE_WIDTH,
        borderColor: selected ? '#1773eb' : '#e5e7eb',
        boxShadow: selected ? '0 0 0 2px #1773eb80' : undefined,
      }}
      onMouseEnter={() => setHovered(true)}
      // An image that appears under a resting pointer (a sewn result replacing
      // the pieces) gets no mouseenter until the pointer leaves and returns;
      // the first move inside it counts as arriving.
      onMouseMove={() => { if (!hovered) setHovered(true) }}
      onMouseLeave={() => setHovered(false)}
    >
      <Handle
        type="target"
        position={Position.Left}
        style={{ width: 8, height: 8, background: '#6B7280', border: '2px solid white' }}
      />

      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL from IndexedDB; nothing for next/image to optimise */}
      <img src={data.imageUrl} alt={data.label} className="w-full block" draggable={false} />

      <div className="px-2 py-1 bg-gray-50 border-t border-gray-100">
        <span className="text-[10px] text-gray-500 truncate block">{data.label}</span>
      </div>

      {hovered && (
        <div className="nodrag absolute top-2 right-2 flex gap-1">
          {data.pieces?.length && data.onUnsew ? (
            <button
              className="bg-white/90 hover:bg-blue-50 text-gray-500 hover:text-blue-600 rounded p-1 shadow transition-colors"
              onClick={() => data.onUnsew?.(id)}
              title={`Unsew into the ${data.pieces.length} original screenshots`}
            >
              <Scissors size={13} />
            </button>
          ) : null}
          <button
            className="bg-white/90 hover:bg-red-50 text-gray-500 hover:text-red-500 rounded p-1 shadow transition-colors"
            onClick={() => data.onDelete(id)}
            title="Remove image"
          >
            <Trash2 size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
