import { createElement as h } from 'react'

export default function PriorityZoneList({
  zones,
  selectedId,
  select,
  t,
  format,
}) {
  return h(
    'ol',
    {
      className: 'layer-buttons priority-zone-list',
      'aria-label': t('priorityZones.ranking'),
    },
    zones.map(({ id, rank, buildingCount, score }) =>
      h(
        'li',
        { key: id },
        h(
          'button',
          {
            type: 'button',
            className: id === selectedId ? 'active' : undefined,
            'aria-pressed': id === selectedId,
            onClick: () => select(id),
          },
          h('strong', null, t('priorityZones.zone', { rank })),
          h(
            'small',
            null,
            t('priorityZones.listSummary', {
              count: format(buildingCount),
              score: format(score),
            }),
          ),
        ),
      ),
    ),
  )
}
