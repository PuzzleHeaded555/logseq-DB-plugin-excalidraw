import type { LibraryItems } from '@excalidraw/excalidraw/types/types'
import type { BlockEntity } from '@logseq/libs/dist/LSPlugin.user'

import { DEFAULT_EXCALIDRAW_LIBRARY_ITEMS, EXCALIDRAW_FILE_PROMPT } from '@/lib/constants'
import { LIBRARY_PAGE_NAME, findJsonBlock, genBlockData, getBlockText, parseStoredJson } from '@/lib/utils'

const PAGE_NAME = LIBRARY_PAGE_NAME
const PROMPT_TEXT = 'This file is used to store excalidraw information'

const isLibraryItems = (data: unknown): data is LibraryItems => Array.isArray(data)

const findLibraryBlock = (blocks: BlockEntity[] | null | undefined) => {
  // prefer a non-empty library block, fall back to the first (possibly empty) one
  const nonEmpty = findJsonBlock(blocks, (data) => isLibraryItems(data) && data.length > 0)
  return nonEmpty ?? findJsonBlock(blocks, isLibraryItems)
}

/**
 * Remove the duplicated "do not edit" prompt blocks and empty `[]` blocks that older versions
 * appended to the library page on every startup (happens with Logseq DB graphs, where the page
 * lookup at startup could miss the existing page).
 */
let cleanedUp = false
export const cleanupLibraryPage = async () => {
  if (cleanedUp) return
  const blocks = await logseq.Editor.getPageBlocksTree(PAGE_NAME).catch(() => null)
  if (!blocks?.length) return
  cleanedUp = true
  const keep = findLibraryBlock(blocks)?.block
  let seenPrompt = false
  const toRemove: string[] = []
  for (const block of blocks) {
    if (block.uuid === keep?.uuid) continue
    const text = getBlockText(block)
    if (text.includes(PROMPT_TEXT)) {
      if (seenPrompt) toRemove.push(block.uuid)
      seenPrompt = true
      continue
    }
    const parsed = parseStoredJson(text)
    // only remove empty library blocks; never touch blocks containing library items
    if (parsed && isLibraryItems(parsed.data) && parsed.data.length === 0 && !block.children?.length) {
      toRemove.push(block.uuid)
    }
  }
  for (const uuid of toRemove) {
    await logseq.Editor.removeBlock(uuid)
  }
  if (toRemove.length) console.log(`[excalidraw] removed ${toRemove.length} duplicated library blocks`)
}

/**
 * The library page is created lazily the first time library items are saved,
 * so nothing gets appended at startup.
 */
const bootExcalidrawLibraryItems = async () => {
  // wait for the graph to be ready before inspecting it
  setTimeout(() => cleanupLibraryPage().catch((e) => console.warn('[excalidraw] cleanup failed', e)), 5000)
}

export const getExcalidrawLibraryItems = async (): Promise<LibraryItems> => {
  await cleanupLibraryPage().catch(() => undefined)
  const pageBlocks = await logseq.Editor.getPageBlocksTree(PAGE_NAME).catch(() => null)
  return (findLibraryBlock(pageBlocks)?.data as LibraryItems) ?? DEFAULT_EXCALIDRAW_LIBRARY_ITEMS
}

export const updateExcalidrawLibraryItems = async (items: LibraryItems) => {
  const pageBlocks = await logseq.Editor.getPageBlocksTree(PAGE_NAME).catch(() => null)
  const found = findLibraryBlock(pageBlocks)
  if (found) return logseq.Editor.updateBlock(found.block.uuid, genBlockData(items, found.fenced))

  // no storage block yet: create page (if needed) and append one
  const page = await logseq.Editor.getPage(PAGE_NAME)
  if (!page) {
    try {
      await logseq.Editor.createPage(
        PAGE_NAME,
        { 'excalidraw-plugin-library': 'true' },
        { format: 'markdown', redirect: false },
      )
    } catch {
      await logseq.Editor.createPage(PAGE_NAME, {}, { format: 'markdown', redirect: false })
    }
  }
  const hasPrompt = pageBlocks?.some((b) => getBlockText(b).includes(PROMPT_TEXT))
  if (!hasPrompt) await logseq.Editor.appendBlockInPage(PAGE_NAME, EXCALIDRAW_FILE_PROMPT)
  return logseq.Editor.appendBlockInPage(PAGE_NAME, genBlockData(items))
}

export default bootExcalidrawLibraryItems
