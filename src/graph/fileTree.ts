// The project's files as a folder tree, built from the buildings' file paths.
// Pure functions; the HUD draws it.
import type { WorldModel } from "./model";

export interface TreeFolder {
  kind: "folder";
  /** Full path of the folder; the key for open/closed state. */
  path: string;
  /** Shown name: several levels joined when a folder holds nothing but one folder. */
  name: string;
  children: TreeNode[];
  /** Buildings anywhere below. */
  buildingIds: string[];
}

export interface TreeFile {
  kind: "file";
  path: string;
  name: string;
  buildingId: string;
}

export type TreeNode = TreeFolder | TreeFile;

/** Folder for buildings the graph gives no file path. */
export const NO_PATH = "(no file)";

interface Draft {
  folders: Map<string, Draft>;
  files: TreeFile[];
}

function finish(draft: Draft, path: string, name: string): TreeFolder {
  let node = draft;
  let fullPath = path;
  let shown = name;
  // A chain of folders with a single folder inside reads as one line: "src/app/api".
  while (node.files.length === 0 && node.folders.size === 1 && fullPath !== "") {
    const [childName, child] = [...node.folders.entries()][0];
    fullPath = `${fullPath}/${childName}`;
    shown = `${shown}/${childName}`;
    node = child;
  }
  const folders = [...node.folders.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([childName, child]) => finish(child, fullPath ? `${fullPath}/${childName}` : childName, childName));
  const files = [...node.files].sort((a, b) => a.name.localeCompare(b.name));
  return {
    kind: "folder",
    path: fullPath,
    name: shown,
    children: [...folders, ...files],
    buildingIds: [...folders.flatMap((f) => f.buildingIds), ...files.map((f) => f.buildingId)],
  };
}

/** The whole project as one root folder (path ""), folders before files, both by name. */
export function buildFileTree(model: WorldModel): TreeFolder {
  const root: Draft = { folders: new Map(), files: [] };
  for (const building of model.buildings.values()) {
    const filePath = building.node.filePath;
    const parts = filePath ? filePath.split("/").filter(Boolean) : [NO_PATH, building.label];
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let next = node.folders.get(part);
      if (!next) {
        next = { folders: new Map(), files: [] };
        node.folders.set(part, next);
      }
      node = next;
    }
    node.files.push({
      kind: "file",
      path: filePath ?? `${NO_PATH}/${building.id}`,
      name: parts[parts.length - 1] ?? building.label,
      buildingId: building.id,
    });
  }
  return finish(root, "", model.name);
}

/** Paths of the folders to open so that a building's file shows. */
export function foldersTo(root: TreeFolder, buildingId: string): string[] {
  const path: string[] = [];
  const walk = (folder: TreeFolder): boolean => {
    for (const child of folder.children) {
      if (child.kind === "file" ? child.buildingId === buildingId : walk(child)) {
        path.push(folder.path);
        return true;
      }
    }
    return false;
  };
  walk(root);
  return path.reverse();
}
