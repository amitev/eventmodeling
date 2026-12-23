import { createContext } from 'react';

// What the nodes may ask the board to do. `Board()` provides the real values.
export const BoardActions = createContext({
  editScenario: () => {},
  newScenarioId: () => '',
  rememberCopy: () => {},
  copyContext: () => {},
  openInfo: () => {},
  openModelingTask: () => {},
  openFields: () => {},
  openHtml: () => {},
  viewHtml: () => {},
  goToOriginal: () => {},
  openMovie: () => {},
  viewScenarios: () => {},
  readInfo: () => {},
  titleEditId: null,
  clearTitleEdit: () => {},
  contexts: [],
  setChapterContext: () => {},
  addContext: () => {},
  activate: () => {},
  clearCell: () => {},
  addSliceAfter: () => {},
  removeSlice: () => {},
  selectCell: () => {},
  selectSlice: () => {},
  headerSliceId: null,
  removeLane: () => {},
  addLaneAfter: () => {},
  removeChapter: () => {},
  compactChapter: () => {},
  overview: false,
  screenHoverZoom: false,
  activeId: null,
});

export const CopySelection = createContext(new Set());
