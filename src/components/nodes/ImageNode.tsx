'use client'

import { useState } from 'react'
import { NodeProps, Handle, Position, NodeResizeControl, useStore } from '@xyflow/react'
import { Trash2, Scissors } from 'lucide-react'
import { ImageNodeData } from '@/lib/types'

/**
 * Board-space width of an image card when it has not been resized; the
 * placement ghost scales this by zoom. A resized card stores its width on the
 * node (`width`, optional, so boards saved before resizing load at this).
 * Height is never stored: it follows the picture's own aspect ratio.
 */
export const IMAGE_NODE_WIDTH = 320
/** A card narrower than this is unreadable; wider than this is a poster. */
export const IMAGE_MIN_WIDTH = 160
export const IMAGE_MAX_WIDTH = 1600

export default function ImageNode({ id, data: rawData, selected }: NodeProps) {
  const data = rawData as unknown as ImageNodeData
  const [hovered, setHovered] = useState(false)
  // The node's own stored width, not the `width` prop: that prop is the
  // measured size, which would feed the card's own render back to it (an
  // unmeasured card reads as 0 and would stay collapsed) and would not shrink
  // again when undo removes the stored width.
  const storedWidth = useStore((s) => s.nodeLookup.get(id)?.width)
  // Not clamped here: React Flow sizes the node's wrapper from the stored
  // width as well, so a clamp on read alone would put a smaller card inside a
  // wider hit area. A stored width outside the limits can only come from
  // edited storage today; clamping it belongs on the load path, with a
  // matching load-integrity normalisation, when something can produce one.
  const cardWidth = storedWidth && storedWidth > 0 ? storedWidth : IMAGE_NODE_WIDTH

  return (
    <div
      className="relative rounded-lg border shadow-md bg-white"
      style={{
        width: cardWidth,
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

      {/* Width only, from either side, while selected: the picture keeps its
          own aspect ratio, so there is nothing to drag vertically, and handles
          that only exist on a selected card leave box-select and group drag
          alone. A horizontal control writes only the width onto the node;
          no height is ever stored. */}
      {selected &&
        (['left', 'right'] as const).map((side) => (
          <NodeResizeControl
            key={side}
            nodeId={id}
            position={side}
            resizeDirection="horizontal"
            minWidth={IMAGE_MIN_WIDTH}
            maxWidth={IMAGE_MAX_WIDTH}
            color="#1773eb"
            style={{ width: 8, height: 28, borderRadius: 4, border: '2px solid white', boxShadow: '0 1px 3px rgba(0,0,0,0.3)' }}
          />
        ))}

      <div className="rounded-t-lg overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element -- a data URL from IndexedDB; nothing for next/image to optimise */}
        <img src={data.imageUrl} alt={data.label} className="w-full block" draggable={false} />
      </div>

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
