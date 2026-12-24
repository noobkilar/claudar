import { basename } from 'node:path';
import { BadRequest } from './http.mjs';
import { pickFolder, createPickedFolders } from './folderpick.mjs';
import { isKeptId, homeDirectory } from './keptspaces.mjs';

const LABEL_MAX = 80;
const labelOf = (value) => {
  const label = String(value ?? '').trim().slice(0, LABEL_MAX);
  if (!label) throw new BadRequest('label');
  return label;
};
// A herdr workspace id or the id of a space Claudar keeps.
export const spaceIdOf = (value) => {
  const id = String(value ?? '');
  if (id !== 'root' && !/^w\d+$/.test(id) && !isKeptId(id)) throw new BadRequest('space');
  return id;
};

// The menu's spaces: herdr workspaces, and the ones Claudar keeps over them (a name and a folder)
// when herdr closes the workspace because its last session left.
export function spaceRoutes({ allRows, held = () => [], herdr, kept, home, startFolder, trustFolder = async () => false, changed = () => {}, pick = pickFolder, picked = createPickedFolders() }) {
  const sessionsIn = (id) => {
    const workspaceId = isKeptId(id) ? kept.find(id)?.workspaceId : id;
    return workspaceId ? allRows().some((r) => r.workspace?.id === workspaceId) || held().some((h) => h.workspaceId === workspaceId) : false;
  };
  return {
    // The system's own folder dialog, opened on this machine: the answer is the chosen folder, or why there is none.
    'POST /fs/pick': async ({ body }) => {
      const result = await pick({ start: homeDirectory(body?.start || startFolder || home, home) ?? home });
      if (result.isUnavailable) return { status: 501, json: { error: 'no-system-dialog' } };
      if (result.isCancelled) return { json: { isCancelled: true } };
      const folder = picked.remember(result.path);
      return folder ? { json: { path: folder, name: basename(folder) || folder } } : { status: 400, json: { error: 'not-a-folder' } };
    },
    'POST /spaces/create': async ({ body }) => {
      const space = kept.create({ label: labelOf(body.label), dir: body.dir, isPicked: picked.take(body.dir) });
      if (!space) return { status: 400, json: { error: 'bad-folder', why: 'The folder must exist inside the home folder.' } };
      const trusting = trustFolder(space.dir);
      changed();
      return { json: { id: space.id, isTrusted: await trusting } };
    },
    'POST /spaces/rename': async ({ body }) => {
      const id = spaceIdOf(body.id);
      const label = labelOf(body.label);
      const space = kept.resolve(id);
      if (space) {
        kept.rename(space.id, label);
        if (space.workspaceId && !isKeptId(id)) await herdr.renameWorkspace(space.workspaceId, label);
        else if (space.workspaceId) await herdr.renameWorkspace(space.workspaceId, label).catch(() => {});
      } else {
        await herdr.renameWorkspace(id, label);
      }
      changed();
      return { status: 204 };
    },
    'POST /spaces/delete': async ({ body }) => {
      const id = spaceIdOf(body.id);
      if (sessionsIn(id)) return { status: 409, json: { error: 'not-empty', why: 'A session is still open in this space: move or close it first.' } };
      const space = kept.resolve(id);
      const workspaceId = space ? space.workspaceId : id;
      if (space) kept.remove(space.id);
      if (workspaceId) await herdr.closeWorkspace(workspaceId).catch(() => {});
      changed();
      return { status: 204 };
    },
    'POST /spaces/move-session': async ({ body }) => {
      const sessionId = String(body.sessionId ?? '');
      const id = spaceIdOf(body.space);
      const row = allRows().find((r) => r.sessionId === sessionId);
      if (!row?.pane) return { status: 404, json: { error: 'no-session' } };
      const target = await kept.startTarget(id);
      if (!target) return { status: 404, json: { error: 'no-space' } };
      if (row.workspace?.id === target.workspaceId) return { status: 204 };
      await herdr.movePaneToWorkspace(row.pane, target.workspaceId);
      return { status: 204 };
    },
  };
}
