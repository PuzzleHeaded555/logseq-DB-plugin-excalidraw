import { Excalidraw, Button, MainMenu, WelcomeScreen, getSceneVersion, Footer } from '@excalidraw/excalidraw'
import type { ExcalidrawElement } from '@excalidraw/excalidraw/types/element/types'
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types/types'
import type { LibraryItems } from '@excalidraw/excalidraw/types/types'
import type { BlockIdentity } from '@logseq/libs/dist/LSPlugin'
import { debounce } from 'lodash-es'
import React, { useEffect, useRef, useState } from 'react'
import { BiSlideshow } from 'react-icons/bi'
import { BsLayoutSidebarInset } from 'react-icons/bs'
import { FiArrowLeft, FiArrowRight } from 'react-icons/fi'
import { IoAppsOutline } from 'react-icons/io5'
import { TbLogout, TbBrandGithub, TbArrowsMinimize } from 'react-icons/tb'

import { getExcalidrawLibraryItems, updateExcalidrawLibraryItems } from '@/bootstrap/excalidrawLibraryItems'
import { Input } from '@/components/ui/input'
import { useToast } from '@/components/ui/use-toast'
import useSlides from '@/hook/useSlides'
import {
  cn,
  type DrawingLoadStatus,
  getExcalidrawInfoFromPage,
  getLangCode,
  getMinimalAppState,
  saveExcalidrawDataToPage,
  UnsafeSaveError,
} from '@/lib/utils'
import getI18N from '@/locales'
import type { ExcalidrawData, PluginSettings } from '@/type'

import SlidesOverview from './SlidesOverview'
import SlidesPreview from './SlidesPreview'
import TagSelector from './TagSelector'

export type Theme = 'light' | 'dark'
export enum EditorTypeEnum {
  App = 'app',
  Page = 'page',
}
const WAIT = 1000
const updatePageProperty = debounce((block: BlockIdentity, key: string, value: string) => {
  logseq.Editor.upsertBlockProperty(block, key, value)
}, WAIT)

const Editor: React.FC<
  React.PropsWithChildren<{
    pageName: string
    onClose?: () => void
    type?: EditorTypeEnum
  }>
> = ({ pageName, onClose, type = EditorTypeEnum.App }) => {
  const [excalidrawData, setExcalidrawData] = useState<ExcalidrawData>()
  const [libraryItems, setLibraryItems] = useState<LibraryItems>()
  const [theme, setTheme] = useState<Theme>()
  const pagePropertyBlockUUIDRef = useRef<string>()
  const currentExcalidrawDataRef = useRef<ExcalidrawData>()
  // const [currentExcalidrawData, setCurrentExcalidrawData] = useState<ExcalidrawData>()
  const sceneVersionRef = useRef<number>()
  const [excalidrawAPI, setExcalidrawAPI] = useState<ExcalidrawImperativeAPI | null>(null)
  const { frames, isFirst, isLast, activeFrameIndex, updateFrames, prev, next } = useSlides(excalidrawAPI)
  const [slidesModeEnabled, setSlidesModeEnabled] = useState(false)
  const [showSlidesPreview, setShowSlidesPreview] = useState(true)
  const [showSlidesOverview, setShowSlidesOverview] = useState(false)

  // status of the stored drawing data when the editor opened
  const [loadStatus, setLoadStatus] = useState<DrawingLoadStatus>()
  // the user chose to open an empty drawing although the stored data could not be read
  const [confirmedNextToUnreadable, setConfirmedNextToUnreadable] = useState(false)
  const confirmedNextToUnreadableRef = useRef(false)

  const [aliasName, setAliasName] = useState<string>()
  const [tag, setTag] = useState<string>()

  const { toast } = useToast()
  const { editor: i18nEditor } = getI18N()

  // save excalidraw data to currentExcalidrawDataRef
  const onExcalidrawChange = debounce(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      // const blockData = genBlockData({
      //   ...excalidrawData,
      //   elements: excalidrawElements,
      //   appState: getMinimalAppState(appState),
      //   files,
      // });
      // if (blockUUIDRef.current)
      //   logseq.Editor.updateBlock(blockUUIDRef.current, blockData);
      currentExcalidrawDataRef.current = {
        elements,
        appState,
        files,
      }
      const sceneVersion = getSceneVersion(elements)
      // fix https://github.com/excalidraw/excalidraw/issues/3014
      if (sceneVersionRef.current !== sceneVersion) {
        sceneVersionRef.current = sceneVersion
        // setCurrentExcalidrawData({
        //   elements,
        //   appState,
        //   files,
        // })
        updateFrames({ elements, files, theme })
      }
    },
    WAIT,
  )
  // save library items to page
  const onLibraryChange = (items: LibraryItems) => {
    updateExcalidrawLibraryItems(items)
  }
  // save excalidraw data to page
  const onClickClose = (type?: EditorTypeEnum) => {
    const { id, dismiss } = toast({
      variant: 'destructive',
      title: i18nEditor.saveToast.title,
      description: i18nEditor.saveToast.description,
      duration: 0,
    })
    setTimeout(async () => {
      if (currentExcalidrawDataRef.current) {
        console.log('[faiz:] === start save')
        const { elements, appState, files } = currentExcalidrawDataRef.current
        try {
          await saveExcalidrawDataToPage(
            pageName,
            {
              ...excalidrawData,
              elements,
              appState: getMinimalAppState(appState!),
              files,
            },
            { confirmedNextToUnreadable: confirmedNextToUnreadableRef.current },
          )
        } catch (error) {
          // keep the editor open so the drawing is not lost; the user can retry or export
          console.error('[excalidraw] save failed', error)
          dismiss()
          logseq.UI.showMsg(error instanceof UnsafeSaveError ? i18nEditor.saveRefused : i18nEditor.saveFailed, 'error')
          return
        }
        console.log('[faiz:] === end save')
      }
      dismiss()
      onClose?.()
    }, WAIT + 100)
  }

  const onAliasNameChange = (aliasName: string) => {
    setAliasName(aliasName)
    if (pagePropertyBlockUUIDRef.current) {
      updatePageProperty(pagePropertyBlockUUIDRef.current, 'excalidraw-plugin-alias', aliasName)
    }
  }
  const onTagChange = (tag: string) => {
    setTag(tag)
    if (pagePropertyBlockUUIDRef.current) {
      updatePageProperty(pagePropertyBlockUUIDRef.current, 'excalidraw-plugin-tag', tag)
    }
  }

  // initialize excalidraw data
  useEffect(() => {
    getExcalidrawInfoFromPage(pageName).then((data) => {
      setExcalidrawData(data?.excalidrawData)
      setLoadStatus(data?.status)
      pagePropertyBlockUUIDRef.current = data?.meta?.propertyTarget
      setAliasName(data?.meta?.alias || '')
      setTag(data?.meta?.tag || '')
    })
  }, [pageName])
  const onOpenAnyway = () => {
    confirmedNextToUnreadableRef.current = true
    setConfirmedNextToUnreadable(true)
  }
  const showLoadError = loadStatus !== undefined && loadStatus !== 'ok' && !confirmedNextToUnreadable
  const i18nLoadError = i18nEditor.loadError

  // initialize library items
  useEffect(() => {
    getExcalidrawLibraryItems().then((items) => {
      setLibraryItems(items || [])
    })
  }, [])
  // initialize theme
  useEffect(() => {
    logseq.App.getStateFromStore<Theme>('ui/theme').then(setTheme)
  }, [])

  return (
    <div className={cn('w-screen h-screen pt-5 relative', theme === 'dark' ? 'bg-[#121212]' : 'bg-white')}>
      {showLoadError ? (
        <div className="w-full h-full flex items-center justify-center">
          <div
            role="alertdialog"
            className={cn(
              'max-w-lg rounded-lg border p-6 shadow-lg',
              theme === 'dark'
                ? 'bg-[#232329] border-gray-700 text-gray-100'
                : 'bg-white border-gray-200 text-gray-900',
            )}
          >
            <h2 className="text-lg font-semibold mb-2">
              🚨 {loadStatus === 'unreadable' ? i18nLoadError.unreadableTitle : i18nLoadError.missingTitle}
            </h2>
            <p className="text-sm mb-1 font-mono break-all">{pageName}</p>
            <p className="text-sm mb-2">
              {loadStatus === 'unreadable' ? i18nLoadError.unreadableDescription : i18nLoadError.missingDescription}
            </p>
            <p className="text-sm mb-4">
              {loadStatus === 'unreadable' ? i18nLoadError.keepNote : i18nLoadError.missingKeepNote}
            </p>
            <p className="text-xs mb-4 opacity-75">
              {loadStatus === 'unreadable' ? i18nLoadError.openAnywayNote : i18nLoadError.missingOpenAnywayNote}
            </p>
            <div className="flex justify-end gap-3">
              <button
                autoFocus
                className="rounded-md px-4 py-2 text-sm font-medium bg-blue-600 text-white hover:bg-blue-700"
                onClick={() => onClose?.()}
              >
                {i18nLoadError.closeButton}
              </button>
              <button
                className="rounded-md px-4 py-2 text-sm font-medium border border-red-500 text-red-600 hover:bg-red-50"
                onClick={onOpenAnyway}
              >
                {i18nLoadError.openAnywayButton}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {!showLoadError && excalidrawData && libraryItems && (
        <Excalidraw
          excalidrawAPI={(api) => setExcalidrawAPI(api)}
          langCode={getLangCode((logseq.settings as unknown as PluginSettings)?.langCode)}
          initialData={{
            elements: excalidrawData.elements || [],
            appState: excalidrawData.appState
              ? Object.assign({ theme }, getMinimalAppState(excalidrawData.appState))
              : { theme },
            files: excalidrawData?.files || undefined,
            libraryItems,
          }}
          onChange={onExcalidrawChange}
          onLibraryChange={onLibraryChange}
          renderTopRightUI={() => (
            <div className="flex items-center gap-3">
              <Input placeholder="Untitled" value={aliasName} onChange={(e) => onAliasNameChange(e.target.value)} />
              <TagSelector showAdd value={tag} onChange={onTagChange} />
              <Button
                className="!h-[var(--lg-button-size)] !w-auto"
                onSelect={() => setSlidesModeEnabled((_old) => !_old)}
                title={i18nEditor.slidesMode}
              >
                <BiSlideshow className="!w-[14px]" />
              </Button>
              <Button
                className="!h-[var(--lg-button-size)] !w-auto"
                onSelect={() => onClickClose(type)}
                title={i18nEditor.exitButton}
              >
                {type === EditorTypeEnum.App ? (
                  <TbLogout className="!w-[14px]" />
                ) : (
                  <TbArrowsMinimize className="!w-[14px]" />
                )}
              </Button>
            </div>
          )}
        >
          <MainMenu>
            <MainMenu.Item
              icon={<TbBrandGithub />}
              onSelect={() => logseq.App.openExternalLink('https://github.com/haydenull/logseq-plugin-excalidraw')}
            >
              Github
            </MainMenu.Item>
            <MainMenu.DefaultItems.Export />
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.DefaultItems.ToggleTheme />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
          </MainMenu>
          <WelcomeScreen>
            <WelcomeScreen.Hints.ToolbarHint />
            <WelcomeScreen.Center>
              <WelcomeScreen.Center.Logo></WelcomeScreen.Center.Logo>
              <WelcomeScreen.Center.Heading>Logseq Excalidraw Plugin</WelcomeScreen.Center.Heading>
            </WelcomeScreen.Center>
          </WelcomeScreen>
          <Footer>
            {slidesModeEnabled ? (
              <div className="ml-2 flex gap-2 items-center">
                <Button
                  className="!h-[var(--lg-button-size)] !w-auto"
                  onSelect={() => setShowSlidesPreview((_old) => !_old)}
                  title={i18nEditor.slidesPreview}
                >
                  <BsLayoutSidebarInset className="!w-[14px]" />
                </Button>
                <Button
                  className="!h-[var(--lg-button-size)] !w-auto"
                  onSelect={() => setShowSlidesOverview(true)}
                  title={i18nEditor.slidesOverview}
                >
                  <IoAppsOutline className="!w-[14px]" />
                </Button>
                <Button
                  className="!h-[var(--lg-button-size)] !w-auto"
                  onSelect={prev}
                  aria-disabled={isFirst}
                  title={i18nEditor.slidesPrev}
                >
                  <FiArrowLeft className={cn({ 'text-gray-400 !w-[14px]': isFirst })} />
                </Button>
                <Button
                  className="!h-[var(--lg-button-size)] !w-auto"
                  onSelect={next}
                  aria-disabled={isLast}
                  title={i18nEditor.slidesNext}
                >
                  <FiArrowRight className={cn({ 'text-gray-400 !w-[14px]': isLast })} />
                </Button>
                {activeFrameIndex >= 0 ? (
                  <div className="text-base">
                    <span className="text-lg">{activeFrameIndex + 1}</span>
                    <span className="text-gray-400"> / {frames.length}</span>
                  </div>
                ) : null}
              </div>
            ) : null}
          </Footer>
        </Excalidraw>
      )}
      {slidesModeEnabled && showSlidesPreview ? <SlidesPreview api={excalidrawAPI} theme={theme} /> : null}
      <SlidesOverview
        theme={theme}
        className="fixed w-screen h-screen z-50 top-0 left-0"
        open={showSlidesOverview}
        onClose={() => setShowSlidesOverview(false)}
        api={excalidrawAPI}
      />
    </div>
  )
}

export default Editor
