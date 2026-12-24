import type { Language } from '@excalidraw/excalidraw/types/i18n'
import { merge } from 'lodash-es'

import { getLangCode } from '@/lib/utils'
import type { PluginSettings } from '@/type'

import en from './en'
import zhCN from './zh-CN'

export const DEFAULT_LANGUAGE: Language = { code: 'en', label: 'English' }

/**
 * languages
 * The value here must be one of the excalidraw languages
 * https://github.com/excalidraw/excalidraw/blob/master/src/i18n.ts#L14
 */
export const LANGUAGES = [DEFAULT_LANGUAGE].concat([{ code: 'zh-CN', label: '简体中文' }])

export type I18N = typeof en

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }
/** A translation may omit keys; missing keys fall back to English */
export type PartialI18N = DeepPartial<I18N>

const i18nData: Record<string, PartialI18N> = {
  en,
  'zh-CN': zhCN,
}

const getI18N = (): I18N => {
  const translation = i18nData[getLangCode((logseq.settings as unknown as PluginSettings)?.langCode)] ?? {}
  return merge({}, en, translation)
}

export default getI18N
