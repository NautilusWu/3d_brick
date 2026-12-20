import { tr } from '../i18n/language';
import { flushPendingWorkspace } from '../blocks/pendingWorkspace';
import { uid } from '../scene/factory';
import { getState, store } from '../scene/store';
import type { Project } from '../types/scene';
import { saveFolderProject } from './folderProjects';
import { folderFilename } from './projectFile';
import { autosave } from './projectIO';

export async function saveMyWork(saveAs?: string): Promise<string> {
  if (getState().savingFolder || getState().savingBrowser) throw new Error(tr('正在保存，请稍等。'));
  flushPendingWorkspace();
  const { project, folderFile } = getState();
  const name = saveAs === undefined ? folderFile?.name : folderFilename(saveAs);
  if (!name) throw new Error(tr('请先选择另存到 mywork。'));
  const identity = saveAs === undefined ? null : { id: uid('proj'), createdAt: Date.now() };
  const adoptIdentity = (p: Project): Project => identity ? { ...p, meta: { ...p.meta, ...identity } } : p;
  const snapshot = adoptIdentity(project);
  store.set({ savingFolder: true });
  try {
    const file = await saveFolderProject(name, snapshot, saveAs === undefined ? folderFile?.revision : undefined);
    const state = getState();
    if (state.project.meta.id === project.meta.id && state.folderFile === folderFile) {
      const current = state.project === project ? snapshot : adoptIdentity(state.project);
      const browserSave = identity ? undefined : state.browserSave;
      store.set({
        project: current,
        savedProject: snapshot,
        folderFile: file,
        browserSave,
        browserSnapshot: identity ? undefined : state.browserSnapshot,
        ...(identity ? { past: state.past.map(adoptIdentity), future: state.future.map(adoptIdentity) } : {}),
      });
      await autosave({
        project: current, edited: current !== snapshot, folderFile: file, browserSave,
        inLibrary: current === getState().browserSnapshot,
      });
    }
    return file.name;
  } finally {
    store.set({ savingFolder: false });
  }
}
