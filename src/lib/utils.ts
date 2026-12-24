import { type Language } from '@excalidraw/excalidraw/types/i18n'
import type { AppState, LibraryItems } from '@excalidraw/excalidraw/types/types'
import type { BlockEntity, PageEntity, PageIdentity } from '@logseq/libs/dist/LSPlugin.user'
import { type ClassValue, clsx } from 'clsx'
import dayjs from 'dayjs'
import { pick } from 'lodash-es'
import { twMerge } from 'tailwind-merge'

import { type Theme } from '@/components/Editor'
import getI18N, { DEFAULT_LANGUAGE, LANGUAGES } from '@/locales'
import type { ExcalidrawData, PluginSettingsKeys, SettingItemSchema } from '@/type'

import { APP_STATE_PROPERTIES, DEFAULT_EXCALIDRAW_DATA, EXCALIDRAW_FILE_PROMPT } from './constants'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/** Text of a block, across file graphs (`content`) and DB graphs (`title`) */
export const getBlockText = (block?: Partial<BlockEntity> | null): string => {
  const b = block as Record<string, unknown> | null | undefined
  const text = b?.content ?? b?.title ?? b?.fullTitle
  return typeof text === 'string' ? text : ''
}

/**
 * Parse json stored in a block.
 * File graphs store it as a fenced code block: ```json\n{xxx}\n```
 * DB graphs (Logseq 2.x) store code blocks without fences: {xxx}
 */
export const parseStoredJson = (text?: string): { data: unknown; fenced: boolean } | null => {
  if (!text) return null
  const match = text.match(/```[^\n]*\n([\s\S]*?)\n?[ \t]*```/)
  const raw = (match ? match[1] : text).trim()
  if (!raw.startsWith('{') && !raw.startsWith('[')) return null
  try {
    return { data: JSON.parse(raw), fenced: Boolean(match) }
  } catch {
    return null
  }
}

/**
 * get excalidraw data
 * ```json\n{xxx}\n``` or {xxx} --> {xxx}
 */
export const getExcalidrawData = (text?: string): ExcalidrawData | LibraryItems | null => {
  return (parseStoredJson(text)?.data as ExcalidrawData | LibraryItems) ?? null
}
/**
 * gen block data
 * {xxx} --> ```json\n{xxx}\n```  (or raw {xxx} when the target block is a DB code block)
 */
export const genBlockData = (excalidrawData: Record<string, unknown> | LibraryItems, fenced = true) => {
  const json = JSON.stringify(excalidrawData)
  return fenced ? `\`\`\`json\n${json}\n\`\`\`` : json
}

const isDrawingData = (data: unknown): data is ExcalidrawData =>
  Boolean(data) && typeof data === 'object' && !Array.isArray(data) && Array.isArray((data as ExcalidrawData).elements)

/** depth-first list of all blocks in a block tree */
export const flattenBlocks = (blocks?: BlockEntity[] | null): BlockEntity[] => {
  const result: BlockEntity[] = []
  const walk = (list?: unknown[]) =>
    list?.forEach((b) => {
      if (!b || typeof b !== 'object' || Array.isArray(b)) return
      result.push(b as BlockEntity)
      walk((b as BlockEntity).children as unknown[])
    })
  walk(blocks ?? [])
  return result
}

/**
 * Find the block that stores json data, searching by content instead of by position
 * (DB graphs have no page-property block, so the old fixed indexes are off by one).
 */
export const findJsonBlock = (
  blocks: BlockEntity[] | null | undefined,
  predicate: (data: unknown) => boolean,
): { block: BlockEntity; data: unknown; fenced: boolean } | null => {
  for (const block of flattenBlocks(blocks)) {
    const parsed = parseStoredJson(getBlockText(block))
    if (parsed && predicate(parsed.data)) return { block, ...parsed }
  }
  return null
}

/**
 * Result of reading a drawing page.
 * - ok: a block parses as drawing data (JSON with an `elements` array)
 * - unreadable: no block parses, but a block looks like drawing data (corrupt or changed)
 * - missing: no block looks like drawing data at all
 */
export type DrawingLoadStatus = 'ok' | 'unreadable' | 'missing'

/** Text that looks like stored drawing data, whether or not it parses. Excludes `{{macro}}` blocks. */
const looksLikeDrawingData = (text: string): boolean => {
  const body = text
    .trim()
    .replace(/^```[^\n]*\n?/, '')
    .trim()
  if (body.startsWith('{{')) return false
  return body.startsWith('{') || text.includes('"elements"')
}

/** Classify the blocks of a drawing page. Pure function, no Logseq calls. */
export const classifyDrawingBlocks = (
  blocks: BlockEntity[] | null | undefined,
): {
  status: DrawingLoadStatus
  found: { block: BlockEntity; data: ExcalidrawData; fenced: boolean } | null
  unreadableBlock: BlockEntity | null
} => {
  const found = findJsonBlock(blocks, isDrawingData)
  if (found)
    return {
      status: 'ok',
      found: found as { block: BlockEntity; data: ExcalidrawData; fenced: boolean },
      unreadableBlock: null,
    }
  const suspect = flattenBlocks(blocks).find((block) => looksLikeDrawingData(getBlockText(block))) ?? null
  return { status: suspect ? 'unreadable' : 'missing', found: null, unreadableBlock: suspect }
}

export const isDbGraph = async (): Promise<boolean> => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return Boolean(await (logseq.App as any).checkCurrentIsDbGraph?.())
  } catch {
    return false
  }
}

export const getPageDisplayName = (page?: Partial<PageEntity> | null): string =>
  (page?.originalName ?? (page?.title as string | undefined) ?? page?.name ?? '') as string

type DrawingPropKey = 'plugin' | 'alias' | 'tag' | 'library'
/** map property keys (camelCase, kebab-case, or DB `:user.property/excalidraw-plugin-alias-XXXX`) to our keys */
const classifyPropKey = (key: string): DrawingPropKey | null => {
  const k = key
    .replace(/^:/, '')
    .replace(/^.*\//, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  if (!k.startsWith('excalidrawplugin')) return null
  if (k.startsWith('excalidrawpluginalias')) return 'alias'
  if (k.startsWith('excalidrawplugintag')) return 'tag'
  if (k.startsWith('excalidrawpluginlibrary')) return 'library'
  return 'plugin'
}

const unwrapPropValue = async (value: unknown): Promise<string | undefined> => {
  if (value === null || value === undefined) return undefined
  if (Array.isArray(value)) return unwrapPropValue(value[0])
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return String(value)
  if (typeof value === 'number') {
    // DB graphs may return property values as entity ids
    try {
      const entity = await logseq.Editor.getBlock(value)
      const text = getBlockText(entity)
      if (text) return text
    } catch {
      // ignore
    }
    return String(value)
  }
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>
    for (const key of ['title', 'value', 'content', 'originalName', 'name']) {
      if (typeof v[key] === 'string') return v[key] as string
    }
    if (typeof v.id === 'number') return unwrapPropValue(v.id)
  }
  return undefined
}

export type DrawingMeta = {
  isDrawing: boolean
  alias?: string
  tag?: string
  /** block/page uuid on which alias/tag properties should be written */
  propertyTarget?: string
}

/**
 * Read excalidraw-plugin page properties for both file graphs (stored on the first "pre-block")
 * and DB graphs (stored on the page entity).
 */
export const getDrawingMeta = async (
  page: Partial<PageEntity> | null | undefined,
  rawBlocks?: BlockEntity[] | null,
): Promise<DrawingMeta> => {
  const firstBlock = rawBlocks?.[0]
  const isPreBlock = Boolean(firstBlock?.['preBlock?'])
  const sources: Array<Record<string, unknown> | undefined | null> = [
    isPreBlock ? (firstBlock?.propertiesTextValues as Record<string, unknown>) : undefined,
    isPreBlock ? (firstBlock?.properties as Record<string, unknown>) : undefined,
    page?.propertiesTextValues as Record<string, unknown>,
    page?.properties as Record<string, unknown>,
    page as Record<string, unknown>,
  ]
  if (page?.uuid) {
    try {
      sources.push(await logseq.Editor.getPageProperties(page.uuid))
    } catch {
      // not available in this logseq version
    }
  }
  const found: Partial<Record<DrawingPropKey, unknown>> = {}
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue
    for (const [key, value] of Object.entries(source)) {
      const type = classifyPropKey(key)
      if (type && found[type] === undefined && value !== undefined && value !== null && value !== '') {
        found[type] = value
      }
    }
  }
  const tag = await unwrapPropValue(found.tag)
  return {
    isDrawing: found.plugin !== undefined,
    alias: await unwrapPropValue(found.alias),
    tag: tag?.toLowerCase?.(),
    propertyTarget: isPreBlock ? firstBlock?.uuid : page?.uuid ?? firstBlock?.uuid,
  }
}

export const getExcalidrawInfoFromPage = async (
  srcPage: PageIdentity,
): Promise<{
  excalidrawData: ExcalidrawData
  /** block that stores the excalidraw data (undefined if not found) */
  block: BlockEntity
  /** whether the data block uses ``` fences (file graph) or is a raw DB code block */
  fenced: boolean
  /** page blocks */
  rawBlocks: BlockEntity[]
  page: PageEntity | null
  meta: DrawingMeta
  /** whether the drawing data could be read; when not 'ok', excalidrawData is the empty default */
  status: DrawingLoadStatus
  /** the block that looks like drawing data but could not be parsed (status 'unreadable') */
  unreadableBlock: BlockEntity | null
}> => {
  const [page, pageBlocks] = await Promise.all([
    logseq.Editor.getPage(srcPage).catch(() => null),
    logseq.Editor.getPageBlocksTree(srcPage),
  ])
  const { status, found, unreadableBlock } = classifyDrawingBlocks(pageBlocks)
  const meta = await getDrawingMeta(page, pageBlocks)
  return {
    status,
    unreadableBlock,
    excalidrawData: found?.data || DEFAULT_EXCALIDRAW_DATA,
    block: found?.block as BlockEntity,
    fenced: found?.fenced ?? true,
    rawBlocks: pageBlocks,
    page,
    meta,
  }
}

/** Thrown when a save would overwrite, or write next to, data in a state the user did not confirm. */
export class UnsafeSaveError extends Error {
  constructor(public status: DrawingLoadStatus) {
    super(`Excalidraw: save refused, drawing data status is "${status}"`)
    this.name = 'UnsafeSaveError'
  }
}

/**
 * Save excalidraw data back to its page, keeping the existing storage format.
 * The page is read again at save time:
 * - status ok, not confirmed: update the readable block.
 * - status not ok, confirmed by the user: append a new block; the unreadable block is left unchanged.
 * - anything else (status changed since the editor opened): refuse with UnsafeSaveError.
 */
export const saveExcalidrawDataToPage = async (
  pageName: string,
  data: Record<string, unknown>,
  options?: { confirmedNextToUnreadable?: boolean },
) => {
  const confirmed = Boolean(options?.confirmedNextToUnreadable)
  const { status, block, fenced } = await getExcalidrawInfoFromPage(pageName)
  if (status === 'ok' && !confirmed && block?.uuid) {
    return logseq.Editor.updateBlock(block.uuid, genBlockData(data, fenced))
  }
  if (status !== 'ok' && confirmed) {
    return logseq.Editor.appendBlockInPage(pageName, genBlockData(data))
  }
  throw new UnsafeSaveError(status)
}

/**
 * listen esc keyup event
 */
export const listenEsc = (callback: () => void) => {
  document.addEventListener('keyup', (e) => {
    if (e.key === 'Escape') {
      callback()
    }
  })
}

export const createSVGElement = (svgString: string) => {
  const parser = new DOMParser()
  const svgDoc = parser.parseFromString(svgString, 'image/svg+xml')
  return svgDoc.documentElement
}

/** Picture shown instead of a drawing preview when the stored data is unreadable or missing */
export const createLoadErrorSvg = (status: DrawingLoadStatus): SVGSVGElement => {
  const { common } = getI18N()
  const text = (status === 'unreadable' ? common.unreadableData : common.missingData)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
  return createSVGElement(
    `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="56" viewBox="0 0 400 56">` +
      `<rect x="1" y="1" width="398" height="54" rx="6" fill="#fff5f5" stroke="#e03131" stroke-width="2"/>` +
      `<text x="16" y="34" font-family="sans-serif" font-size="15" fill="#c92a2a">🚨 ${text}</text>` +
      `</svg>`,
  ) as unknown as SVGSVGElement
}

/**
 * Extract some properties from appState
 */
export const getMinimalAppState = (appState: AppState) => {
  return pick(appState, APP_STATE_PROPERTIES)
}

/**
 * get lang code from language setting
 * en: English -> en
 */
export const getLangCode = (langSetting: string) => langSetting?.split(':')?.[0] || DEFAULT_LANGUAGE.code

/**
 * join excalidraw lang to logseq setting
 * This method must defined together with SETTINGS_SCHEMA, otherwise plugin will initialize error
 */
export const joinLangCode = (lang: Language) => `${lang.code}: ${lang.label}`

/**
 * Logseq settings
 */
export const getSettingsSchema = (): SettingItemSchema<PluginSettingsKeys>[] => {
  const { settings: i18nSettings } = getI18N()
  return [
    {
      key: 'langCode',
      title: i18nSettings.langCode.title,
      type: 'enum',
      default: joinLangCode(DEFAULT_LANGUAGE),
      description: i18nSettings.langCode.description,
      enumPicker: 'select',
      enumChoices: LANGUAGES?.map(joinLangCode),
    },
    {
      key: 'Hand-drawn',
      title: i18nSettings.HandDrawn.title,
      type: 'string',
      default: '',
      description: i18nSettings.HandDrawn.description,
    },
    {
      key: 'Normal',
      title: i18nSettings.Normal.title,
      type: 'string',
      default: '',
      description: i18nSettings.Normal.description,
    },
    {
      key: 'Code',
      title: i18nSettings.Code.title,
      type: 'string',
      default: '',
      description: i18nSettings.Code.description,
    },
  ]
}

export const LIBRARY_PAGE_NAME = 'excalidraw-library-items-storage'

/**
 * get excalidraw pages
 * File graphs: query by page property. DB graphs (Logseq 2.x): property queries may not match imported
 * properties, so also scan pages named `excalidraw-*` and keep the ones that contain drawing data.
 */
export const getExcalidrawPages = async (): Promise<PageEntity[] | null> => {
  const byUuid = new Map<string, PageEntity>()
  const add = (page: PageEntity) => {
    if (!page?.uuid || byUuid.has(page.uuid)) return
    const name = getPageDisplayName(page)
    if (name.toLowerCase() === LIBRARY_PAGE_NAME) return
    byUuid.set(page.uuid, { ...page, originalName: name })
  }
  try {
    const pages = await logseq.DB.q<PageEntity>(`(page-property :excalidraw-plugin "true")`)
    pages?.forEach((p) => p && !(p as unknown as BlockEntity).page && add(p))
  } catch (error) {
    console.warn('[excalidraw] page-property query failed', error)
  }
  try {
    const allPages = (await logseq.Editor.getAllPages()) ?? []
    const candidates = allPages.filter(
      (p) => getPageDisplayName(p).toLowerCase().startsWith('excalidraw-') && !byUuid.has(p.uuid),
    )
    await Promise.all(
      candidates.map(async (p) => {
        const blocks = await logseq.Editor.getPageBlocksTree(p.uuid ?? getPageDisplayName(p)).catch(() => null)
        if (findJsonBlock(blocks, isDrawingData)) add(p)
      }),
    )
  } catch (error) {
    console.warn('[excalidraw] scanning pages failed', error)
  }
  return [...byUuid.values()]
}

/**
 * create or update logseq page property
 */
export const updateLogseqPageProperty = async (pageName: string, properties: Record<string, unknown>) => {
  const upsertBlockPropertyPromises = Object.keys(properties).map((key) =>
    logseq.Editor.upsertBlockProperty(pageName, key, properties?.[key]),
  )
  return Promise.allSettled(upsertBlockPropertyPromises)
}

export const getTags = async (): Promise<string[]> => {
  return getExcalidrawPages().then(async (pages) => {
    console.log('[faiz:] === getTags pages', pages)
    if (!pages) return []
    const promises = pages.map(async (page: PageEntity) => {
      const blocks = await logseq.Editor.getPageBlocksTree(getPageDisplayName(page))
      return (await getDrawingMeta(page, blocks)).tag
    })
    const tags = await Promise.all(promises)
    return [...new Set(tags.filter((t): t is string => Boolean(t)))]
  })
}

export const setTheme = (theme: Theme = 'light') => {
  if (theme === 'light') {
    document.documentElement.classList.remove('dark')
  } else {
    document.documentElement.classList.add('dark')
  }
}

export const createDrawing = async (params?: Partial<{ alias: string; tag: string }>) => {
  const { createDrawing: i18nCreateDrawing } = getI18N()
  const fileName = 'excalidraw-' + dayjs().format('YYYY-MM-DD-HH-mm-ss')
  try {
    const pageProperty: Record<string, string> = {
      'excalidraw-plugin': 'true',
    }
    const { tag, alias } = params || {}
    if (alias) pageProperty['excalidraw-plugin-alias'] = alias
    if (tag) pageProperty['excalidraw-plugin-tag'] = tag
    let page: PageEntity | null = null
    try {
      page = await logseq.Editor.createPage(fileName, pageProperty, { format: 'markdown', redirect: false })
    } catch (error) {
      console.warn('[excalidraw] createPage with properties failed, retrying without', error)
    }
    if (!page) {
      page = await logseq.Editor.createPage(fileName, {}, { format: 'markdown', redirect: false })
      if (page?.uuid) await updateLogseqPageProperty(page.uuid, pageProperty)
    }
    const pageName = getPageDisplayName(page) || fileName
    await logseq.Editor.appendBlockInPage(pageName, EXCALIDRAW_FILE_PROMPT)
    await logseq.Editor.appendBlockInPage(pageName, `{{renderer excalidraw-menu, ${fileName}}}`)
    await logseq.Editor.appendBlockInPage(pageName, genBlockData(DEFAULT_EXCALIDRAW_DATA))
    return { ...page, fileName }
  } catch (error) {
    logseq.UI.showMsg(i18nCreateDrawing.errorMsg, 'error')
    console.error('[faiz:] === create excalidraw error', error)
  }
}

export const copyToClipboard = (text: string) => {
  const textArea = document.createElement('textarea')
  textArea.value = text
  document.body.appendChild(textArea)
  textArea.select()
  document.execCommand('copy')
  document.body.removeChild(textArea)
}
