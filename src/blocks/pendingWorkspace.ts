interface ActiveWorkspace {
  flush: () => void;
  undo: (redo: boolean) => void;
}

let active: ActiveWorkspace | undefined;

export function registerWorkspaceFlush(flush: () => void, undo: ActiveWorkspace['undo']) {
  const workspace = { flush, undo };
  active = workspace;
  return () => {
    if (active === workspace) active = undefined;
  };
}

export function flushPendingWorkspace() {
  active?.flush();
}

export function undoWorkspace(redo: boolean) {
  active?.undo(redo);
}
