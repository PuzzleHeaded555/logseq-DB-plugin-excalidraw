import { exportToSvg } from '@excalidraw/excalidraw'

import type { Theme } from '@/components/Editor'
import { NEW_FILE_EXCALIDRAW_DATA } from '@/lib/constants'
import { createLoadErrorSvg, getBlockText, getExcalidrawInfoFromPage, getPageDisplayName } from '@/lib/utils'
import getI18N from '@/locales'
import type { ExcalidrawData } from '@/type'

// const DEMO_FILE_ORIGINAL_NAME = "excalidraw-2023-04-24-16-39-01";

export const insertSVG = async (containerId: string, svg?: SVGSVGElement, excalidrawData?: ExcalidrawData) => {
  const theme = await logseq.App.getStateFromStore<Theme>('ui/theme')
  const _svg =
    svg ??
    (await exportToSvg(
      excalidrawData ?? {
        elements: [],
        appState: { exportWithDarkMode: theme === 'dark' },
        files: null,
      },
    ))
  setTimeout(() => {
    // remove svg if it exists
    const prevSvg = parent.document.getElementById(containerId)?.querySelector?.('.excalidraw-svg')
    if (prevSvg) prevSvg.remove()

    // insert preview img
    _svg.style.maxWidth = '100%'
    _svg.style.minWidth = '100px'
    _svg.style.height = 'auto'
    _svg.classList.add('excalidraw-svg')
    parent.document.getElementById(containerId)?.prepend?.(_svg)
  }, 0)
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const MIN_WIDTH = 100

/**
 * Store the width as the 3rd macro argument: {{renderer excalidraw, page-name, 480}}
 * width === null removes it (back to natural size).
 */
const persistWidth = async (blockUuid: string, pageName: string, width: number | null) => {
  const block = await logseq.Editor.getBlock(blockUuid)
  const text = getBlockText(block)
  if (!block || !text) return
  const macroRe = /\{\{renderer\s+excalidraw\s*,\s*([^,}]+?)\s*(?:,[^}]*)?\}\}/g
  let replaced = false
  const newText = text.replace(macroRe, (match, name: string) => {
    if (replaced || name.trim() !== pageName.trim()) return match
    replaced = true
    return width === null
      ? `{{renderer excalidraw, ${name.trim()}}}`
      : `{{renderer excalidraw, ${name.trim()}, ${Math.round(width)}}}`
  })
  if (replaced && newText !== text) await logseq.Editor.updateBlock(blockUuid, newText)
}

/**
 * Drag handle on the right edge, like Logseq image resizing. Double click resets to natural size.
 */
const attachResizer = (containerId: string, blockUuid: string, pageName: string, width: number | null, attempt = 0) => {
  const doc = parent.document
  const container = doc.getElementById(containerId) as HTMLElement | null
  const handle = container?.querySelector<HTMLElement>('.excalidraw-resize-handle')
  if (!container || !handle) {
    if (attempt < 20) setTimeout(() => attachResizer(containerId, blockUuid, pageName, width, attempt + 1), 50)
    return
  }
  if (handle.dataset.bound) return
  handle.dataset.bound = 'true'
  // in case the host sanitized the template's inline style
  if (width && !container.style.width) {
    container.style.width = `${width}px`
    container.dataset.width = String(width)
  }

  const stop = (e: Event) => {
    e.preventDefault()
    e.stopPropagation()
  }
  handle.addEventListener('click', stop)
  handle.addEventListener('dblclick', (e) => {
    stop(e)
    container.style.removeProperty('width')
    delete container.dataset.width
    persistWidth(blockUuid, pageName, null)
  })
  handle.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return
    stop(e)
    const startX = e.clientX
    const startWidth = container.getBoundingClientRect().width
    const maxWidth = container.parentElement?.getBoundingClientRect().width || Infinity
    let width = startWidth
    container.dataset.width = String(Math.round(startWidth))
    container.classList.add('excalidraw-resizing')
    doc.body.style.cursor = 'ew-resize'

    const onMove = (ev: MouseEvent) => {
      ev.preventDefault()
      width = Math.min(Math.max(startWidth + ev.clientX - startX, MIN_WIDTH), maxWidth)
      container.style.width = `${width}px`
      container.dataset.width = String(Math.round(width))
    }
    const onUp = (ev: MouseEvent) => {
      stop(ev)
      doc.removeEventListener('mousemove', onMove)
      doc.removeEventListener('mouseup', onUp, true)
      container.classList.remove('excalidraw-resizing')
      doc.body.style.cursor = ''
      if (Math.abs(width - startWidth) >= 1) persistWidth(blockUuid, pageName, width)
    }
    doc.addEventListener('mousemove', onMove)
    doc.addEventListener('mouseup', onUp, true)
  })
}

const bootRenderBlockImage = () => {
  const { preview: i18nPreview } = getI18N()
  // render: {{renderer excalidraw, excalidraw-2021-08-31-16-00-00}}
  logseq.App.onMacroRendererSlotted(async ({ slot, payload: { arguments: args, uuid } }) => {
    const slotType = args?.[0]
    if (slotType === 'excalidraw') {
      const pageName = args?.[1]
      console.log('[faiz:] === render pageName', pageName)

      const rendered = parent.document.getElementById(slot)?.childElementCount
      if (rendered) return

      const page = await logseq.Editor.getPage(pageName)
      if (page === null) {
        return logseq.provideUI({
          key: `excalidraw-${slot}`,
          slot,
          reset: true,
          template: `🚨 Excalidraw: Page Not Found (${pageName})`,
        })
      }
      // get excalidraw data
      const { excalidrawData, meta, status } = await getExcalidrawInfoFromPage(pageName)
      if (status === 'missing' && !meta.isDrawing) {
        return logseq.provideUI({
          key: `excalidraw-${slot}`,
          slot,
          reset: true,
          template: `🚨 Excalidraw: This page is not an excalidraw file (${pageName})`,
        })
      }

      const { elements, appState, files } = excalidrawData
      const id = `excalidraw-${pageName}-${slot}`
      const widthArg = Number.parseFloat(args?.[2] ?? '')
      const width = Number.isFinite(widthArg) && widthArg > 0 ? Math.max(widthArg, MIN_WIDTH) : null
      const widthAttrs = width ? ` data-width="${width}" style="width: ${width}px"` : ''

      const isNewFile = elements?.length === 0 && appState === undefined
      const theme = await logseq.App.getStateFromStore<Theme>('ui/theme')

      // unreadable or missing data: show an error picture, keep the toolbar so the editor can be opened
      const svg =
        status !== 'ok'
          ? createLoadErrorSvg(status)
          : await exportToSvg(
              isNewFile
                ? {
                    ...NEW_FILE_EXCALIDRAW_DATA,
                    appState: { exportWithDarkMode: theme === 'dark' },
                  }
                : {
                    elements,
                    appState: {
                      ...(appState ?? {}),
                      exportWithDarkMode: theme === 'dark',
                    },
                    files,
                  },
            )

      const pageTitle = escapeHtml(getPageDisplayName(page) || pageName)
      const showTitle = escapeHtml(meta.alias || '') || pageTitle
      logseq.provideUI({
        key: `excalidraw-${slot}`,
        slot,
        reset: true,
        template: `<div id="${id}" class="excalidraw-container"${widthAttrs}>
            <div class="excalidraw-resize-handle" title="Drag to resize, double-click to reset"></div>
            <div class="excalidraw-toolbar-container">
              <a data-on-click="navPage" class="excalidraw-title" data-page-name="${pageTitle}" title="${showTitle}">${showTitle}</a>
              <div class="excalidraw-toolbar">
                <a data-on-click="delete" data-page-name="${pageTitle}" data-block-id="${uuid}" title="${i18nPreview.deleteButton}">
                  <i class="ti ti-trash"></i>
                </a>
                <a data-on-click="refresh" data-page-name="${pageTitle}" data-container-id="${id}" title="${i18nPreview.refreshButton}">
                  <i class="ti ti-refresh"></i>
                </a>
                <a data-on-click="edit" data-page-name="${pageTitle}" data-container-id="${id}" title="${i18nPreview.editButton}">
                  <i class="ti ti-edit"></i>
                </a>
                <a data-on-click="fullscreen" data-page-name="${pageTitle}" title="${i18nPreview.fullScreenButton}">
                  <i class="ti ti-maximize"></i>
                </a>
                </div>
            </div>
          </div>`,
      })

      insertSVG(id, svg)
      attachResizer(id, uuid, pageName, width)
    } else if (slotType === 'excalidraw-menu') {
      logseq.provideUI({
        key: `excalidraw-${slot}`,
        slot,
        reset: true,
        template: `WIP`,
      })
    }
  })

  logseq.provideStyle(`
  .excalidraw-container {
    position: relative;
    line-height: 0;
    display: inline-block;
    max-width: 100%;
  }
  .excalidraw-container[data-width] .excalidraw-svg {
    width: 100% !important;
    height: auto;
  }
  .excalidraw-resize-handle {
    position: absolute;
    top: 50%;
    right: -3px;
    transform: translateY(-50%);
    width: 6px;
    height: 48px;
    max-height: 60%;
    border-radius: 3px;
    background: var(--ls-block-bullet-border-color, #888);
    cursor: ew-resize;
    opacity: 0;
    z-index: 2;
    transition: opacity 0.2s ease-in-out;
  }
  .excalidraw-container:hover .excalidraw-resize-handle,
  .excalidraw-container.excalidraw-resizing .excalidraw-resize-handle {
    opacity: 0.8;
  }
  .excalidraw-container.excalidraw-resizing .excalidraw-svg {
    user-select: none;
    pointer-events: none;
  }
  .excalidraw-container:hover .excalidraw-toolbar-container {
    opacity: 1;
  }
  .excalidraw-toolbar-container {
    display: flex;
    justify-content: space-between;
    opacity: 0;
    transition: opacity 0.3s ease-in-out;
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    padding: 10px 6px;
    background-image: linear-gradient(var(--ls-primary-background-color),transparent);
  }
  .excalidraw-title {
    line-height: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .excalidraw-toolbar {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
  }
  .excalidraw-toolbar a {
    width: 18px;
    height: 18px;
    line-height: 0;
  }
  `)
}

export default bootRenderBlockImage
