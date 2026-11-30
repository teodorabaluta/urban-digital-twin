import { useEffect, useState } from 'react'
import { fetchPriorityZones } from '../api'
import {
  clampPriorityZoneParams,
  schedulePriorityZoneRequest,
} from '../utils/priorityZones'

export function usePriorityZones(active) {
  const [visible, setVisible] = useState(true)
  const [params, setParams] = useState(() => clampPriorityZoneParams({}))
  const [selectedId, select] = useState(null)
  const [request, setRequest] = useState(null)
  const [retryCount, setRetryCount] = useState(0)
  const key = `${params.radiusM},${params.minBuildings},${retryCount}`

  useEffect(() => {
    if (!active || !visible) return
    const controller = new AbortController()
    const cancel = schedulePriorityZoneRequest(async () => {
      try {
        const data = await fetchPriorityZones(params, {
          signal: controller.signal,
        })
        if (!Array.isArray(data?.zones))
          throw new Error('Invalid priority zones data')
        if (!controller.signal.aborted) setRequest({ key, data })
      } catch {
        if (!controller.signal.aborted) setRequest({ key, error: true })
      }
    })
    return () => {
      cancel()
      controller.abort()
    }
  }, [active, visible, params, key])

  const current = visible && request?.key === key ? request : null
  return {
    visible,
    setVisible,
    params,
    setParam: (name, value) => {
      setParams((previous) =>
        clampPriorityZoneParams({ ...previous, [name]: value }),
      )
      select(null)
    },
    data: current?.data,
    error: current?.error,
    selectedZone: current?.data?.zones.find((zone) => zone.id === selectedId),
    select,
    retry: () => setRetryCount((count) => count + 1),
  }
}
