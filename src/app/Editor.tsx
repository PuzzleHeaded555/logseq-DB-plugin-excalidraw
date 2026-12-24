import { useAtom } from 'jotai'
import { type FC, useEffect } from 'react'

import { insertSVG } from '@/bootstrap/renderBlockImage'
import Editor, { type Theme } from '@/components/Editor'
import { Toaster } from '@/components/ui/toaster'
import { createLoadErrorSvg, getExcalidrawInfoFromPage, getTags, setTheme } from '@/lib/utils'
import { tagsAtom } from '@/model/tags'

const EditorApp: FC<{ pageName: string; renderSlotId?: string }> = ({ pageName, renderSlotId }) => {
  const [, setTags] = useAtom(tagsAtom)
  const onClose = async () => {
    // refresh render block image
    if (pageName && renderSlotId) {
      const { excalidrawData, status } = await getExcalidrawInfoFromPage(pageName)
      insertSVG(renderSlotId, status !== 'ok' ? createLoadErrorSvg(status) : undefined, excalidrawData)
    }
    logseq.hideMainUI()
  }
  useEffect(() => {
    getTags().then(setTags)
  }, [])
  // initialize theme
  useEffect(() => {
    logseq.App.getStateFromStore<Theme>('ui/theme').then(setTheme)
  }, [])
  return (
    <>
      <div className="w-screen h-screen flex items-center justify-center overflow-auto">
        <div className="w-screen h-screen fixed top-0 left-0" onClick={() => logseq.hideMainUI()}></div>
        <Editor pageName={pageName} onClose={onClose} />
      </div>
      <Toaster />
    </>
  )
}

export default EditorApp
