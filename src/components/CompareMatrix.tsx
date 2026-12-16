'use client'

import { Fragment } from 'react'
import { X } from 'lucide-react'
import TypeBadge, { typeLabel } from '@/components/TypeBadge'
import { differsInline, differsTitle, type FieldGroup, type ManyComparison } from '@/lib/compare-many'

interface Props {
  result: ManyComparison
  onClose: () => void
  /** Takes a column out; offered from three columns up, since two is the least a comparison holds. */
  onRemove: (typeId: string) => void
  /** Selected content types that are not columns yet. */
  addable: number
  onAddSelected: () => void
}

/** The row's tooltip: the name, then every difference spelled out per type. */
function rowTitle(row: FieldGroup): string {
  return row.differs ? `${row.name}: ${differsTitle(row.differences)}` : row.name
}

/**
 * Two or more content types side by side: one row per field, one column per
 * type, the field's type badge where the type has it. Rows are banded by how
 * many types share them, and a type whose every field appears in another is
 * called out, since that is the type a model review usually asks about.
 */
export default function CompareMatrix({ result, onClose, onRemove, addable, onAddSelected }: Props) {
  const { columns, inAll, inSome, inOne, subsets, identical } = result
  const labelOf = (id: string) => columns.find((c) => c.id === id)?.label ?? id
  // With two columns there is no "some": a field is in both or in one
  const two = columns.length === 2
  const differing = inAll.filter((row) => row.differs).length
  const onlyIn = (id: string) => inOne.filter((row) => id in row.members).length
  const bands: { title: string; rows: FieldGroup[] }[] = [
    { title: two ? 'In both' : `In all ${columns.length}`, rows: inAll },
    { title: 'In some', rows: inSome },
    { title: 'In one only', rows: inOne },
  ]

  return (
    <div
      className="absolute bottom-4 left-4 z-40 bg-white border border-gray-200 rounded-xl shadow-xl p-3 max-h-[70vh] overflow-auto"
      style={{ width: Math.min(720, 240 + columns.length * 96) }}
      data-testid="compare-matrix"
    >
      <div className="flex items-center justify-between gap-3 mb-1">
        <p className="text-[11px] font-bold text-gray-900 truncate">Comparing {columns.length} content types</p>
        <span className="flex items-center gap-3 flex-shrink-0">
          {addable > 0 && (
            <button className="text-[11px] text-blue-600 hover:text-blue-800 transition-colors" onClick={onAddSelected} data-testid="compare-add-selected">
              Add selected ({addable})
            </button>
          )}
          <button className="text-[11px] text-gray-400 hover:text-gray-700 transition-colors" onClick={onClose}>
            Close
          </button>
        </span>
      </div>

      {/* The conclusion first, then the table */}
      <p className="text-[11px] text-gray-600 mb-2" data-testid="compare-summary">
        {two
          ? `${inAll.length} field${inAll.length === 1 ? '' : 's'} in both${differing ? ` (${differing} differing)` : ''}, ${onlyIn(columns[0].id)} only in ${columns[0].label}, ${onlyIn(columns[1].id)} only in ${columns[1].label}.`
          : `${inAll.length} field${inAll.length === 1 ? '' : 's'} in all of them, ${inSome.length} in some, ${inOne.length} in one only.`}
        {identical.map((ids) => (
          <span key={ids.join('|')} className="block mt-0.5 text-amber-700" data-testid="compare-identical">
            {ids.map(labelOf).join(', ').replace(/, ([^,]*)$/, ' and $1')} have the same fields.
          </span>
        ))}
        {subsets.map((s) => (
          <span key={`${s.of}-${s.within}`} className="block mt-0.5 text-amber-700" data-testid="compare-subset">
            Everything in {labelOf(s.of)} is also in {labelOf(s.within)}.
          </span>
        ))}
      </p>

      <div
        className="grid items-center gap-x-2 gap-y-0.5 text-[11px]"
        style={{ gridTemplateColumns: `minmax(120px, 1fr) repeat(${columns.length}, minmax(72px, auto))` }}
      >
        <div />
        {columns.map((c, i) => (
          <div key={c.id} className="font-semibold text-gray-700 text-center sticky top-0 bg-white py-0.5 flex items-center justify-center gap-0.5 min-w-0" title={c.label} data-testid="compare-column">
            <span className="text-[9px] text-blue-700 flex-shrink-0">{i + 1}</span>
            <span className="truncate">{c.label}</span>
            {columns.length > 2 && (
              <button
                className="flex-shrink-0 text-gray-300 hover:text-gray-700 transition-colors"
                onClick={() => onRemove(c.id)}
                title={`Remove ${c.label} from the comparison`}
                data-testid="compare-remove"
              >
                <X size={10} />
              </button>
            )}
          </div>
        ))}

        {bands.map((band) =>
          band.rows.length === 0 ? null : (
            <Fragment key={band.title}>
              <div
                className="text-[9px] font-bold uppercase tracking-wider text-gray-400 pt-2 pb-0.5"
                style={{ gridColumn: `1 / span ${columns.length + 1}` }}
              >
                {band.title}
              </div>
              {band.rows.map((row) => (
                <Fragment key={Object.values(row.members).map((m) => m.id).join('|')}>
                  {/* The name gives way before the markers: what differs must stay readable */}
                  <div className="min-w-0 text-gray-700 flex items-center gap-1" title={rowTitle(row)}>
                    <span className="truncate min-w-[3ch]">{row.name}</span>
                    {row.fuzzy && <span className="text-[9px] text-gray-400 flex-shrink-0" title="Names matched approximately">≈</span>}
                    {row.differs && (
                      <span className="text-[9px] text-amber-600 flex-shrink-0 whitespace-nowrap" data-testid="compare-differs">
                        differs: {differsInline(row.differences)}
                      </span>
                    )}
                  </div>
                  {columns.map((c) => {
                    const field = row.members[c.id]
                    return (
                      <div key={c.id} className="flex items-center justify-center py-0.5" data-testid={field ? 'compare-cell-has' : 'compare-cell-empty'}>
                        {field ? (
                          <TypeBadge type={field.type} isArray={field.isArray} title={`${field.name} · ${typeLabel(field.type, field.isArray)}`} />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-gray-200" />
                        )}
                      </div>
                    )
                  })}
                </Fragment>
              ))}
            </Fragment>
          )
        )}
      </div>
    </div>
  )
}
