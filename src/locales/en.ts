export default {
  settings: {
    langCode: {
      title: 'Language',
      description: 'Plugin Language, restart logseq to take effect',
    },
    HandDrawn: {
      title: 'Hand-drawn Font Family',
      description: 'Custom Hand-drawn font family, restart logseq to take effect',
    },
    Normal: {
      title: 'Normal Font Family',
      description: 'Custom Normal font family, restart logseq to take effect',
    },
    Code: {
      title: 'Code Font Family',
      description: 'Custom Code font family, restart logseq to take effect',
    },
  },
  preview: {
    deleteButton: 'Delete preview and drawing file',
    refreshButton: 'Refresh preview',
    editButton: 'Edit drawing',
    fullScreenButton: 'Full screen',
  },
  editor: {
    slidesMode: 'Slides Mode',
    exitButton: 'Save and exit',
    slidesPreview: 'Slides Preview',
    slidesOverview: 'Slides Overview',
    slidesPrev: 'Prev',
    slidesNext: 'Next',
    frameNotFound: 'Frame not found',
    saveToast: {
      title: 'Saving...',
      description: 'When contains a lot of elements or images, it may take a while.',
    },
    loadError: {
      unreadableTitle: 'Cannot read this drawing',
      missingTitle: 'This drawing has no data block',
      unreadableDescription:
        'The page has a data block, but its content is not valid drawing data. It may be damaged or edited by hand.',
      missingDescription: 'The page has no block with drawing data. It may have been deleted or moved.',
      keepNote: 'Nothing has been changed. Copy the block before you edit or repair it.',
      closeButton: 'Close',
      openAnywayButton: 'Open an empty drawing anyway',
      openAnywayNote: 'Saving will add a new data block to the page. The existing block is left unchanged.',
      missingKeepNote: 'Nothing has been changed.',
      missingOpenAnywayNote: 'Saving will add a new data block to the page.',
    },
    saveRefused:
      'Excalidraw: save refused. The drawing data on the page changed since the editor opened. Nothing was written; the editor stays open.',
    saveFailed: 'Excalidraw: failed to save drawing. The editor stays open.',
  },
  createDrawing: {
    tag: '🎨 Excalidraw: Create New Drawing',
    errorMsg: 'Create excalidraw error',
  },
  common: {
    pageNotFound: 'The page corresponding to the drawing is not found',
    unreadableData: 'Excalidraw: cannot read drawing data',
    missingData: 'Excalidraw: drawing data block not found',
  },
}
