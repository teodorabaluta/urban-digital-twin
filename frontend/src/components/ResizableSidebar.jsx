import { useCallback, useEffect, useState } from 'react'
import { getUiScale } from '../utils/uiScale'

const BASE_WIDTH = 340
const MIN_WIDTH = 280
const STORAGE_KEY = 'sidebarWidthV2'

const maxWidth = () => Math.max(MIN_WIDTH, Math.round(window.innerWidth * 0.6))
const clamp = (value) => Math.min(maxWidth(), Math.max(MIN_WIDTH, value))

const defaultWidth = () => clamp(Math.round(BASE_WIDTH * getUiScale()))

// Wider screens start with a wider (and proportionally larger) panel
function initialWidth() {
  const saved = Number(localStorage.getItem(STORAGE_KEY))
  if (saved) return clamp(saved)
  return defaultWidth()
}

function ResizableSidebar({ children }) {
  const [width, setWidth] = useState(initialWidth)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--sidebar-width', `${width}px`)
    localStorage.setItem(STORAGE_KEY, String(width))
  }, [width])

  useEffect(() => {
    if (!dragging) return undefined

    const onMove = (event) => setWidth(clamp(event.clientX))
    const onUp = () => setDragging(false)

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    document.body.classList.add('resizing-sidebar')

    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      document.body.classList.remove('resizing-sidebar')
    }
  }, [dragging])

  const onKeyDown = useCallback((event) => {
    if (event.key === 'ArrowLeft') setWidth((w) => clamp(w - 20))
    if (event.key === 'ArrowRight') setWidth((w) => clamp(w + 20))
  }, [])

  return (
    <>
      <aside className="sidebar">
        <div className="sidebar-inner">{children}</div>
      </aside>
      <div
        className={`sidebar-handle${dragging ? ' active' : ''}`}
        role="separator"
        aria-orientation="vertical"
        tabIndex={0}
        onPointerDown={() => setDragging(true)}
        onDoubleClick={() => setWidth(defaultWidth())}
        onKeyDown={onKeyDown}
      />
    </>
  )
}

export default ResizableSidebar
