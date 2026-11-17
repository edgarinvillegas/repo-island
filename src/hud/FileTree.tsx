// The project's folders and files as a tree, next to the city. Each file is a
// building: click one to inspect it, double-click to fly there. Folders show
// how many of their buildings are lit.
import { useEffect, useMemo, useRef, useState } from "react";
import { buildFileTree, foldersTo, type TreeFolder, type TreeNode } from "../graph/fileTree";
import { ROLE_INFO } from "../graph/role";
import { useGame, type LoadedWorld } from "../game/store";
import { districtHue } from "../world/palette";

function Folder({
  world,
  folder,
  open,
  toggle,
  depth,
}: {
  world: LoadedWorld;
  folder: TreeFolder;
  open: ReadonlySet<string>;
  toggle: (path: string) => void;
  depth: number;
}) {
  const understood = useGame((s) => s.understood);
  const isOpen = open.has(folder.path);
  const lit = folder.buildingIds.reduce((sum, id) => sum + (understood.has(id) ? 1 : 0), 0);
  return (
    <li>
      <button
        type="button"
        className="tree-folder"
        aria-expanded={isOpen}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => toggle(folder.path)}
      >
        <i aria-hidden="true">{isOpen ? "▾" : "▸"}</i>
        <span>{folder.name}</span>
        <em title="Buildings understood (fully lit) of all in this folder">
          {lit}/{folder.buildingIds.length}
        </em>
      </button>
      {isOpen && (
        <ul>
          {folder.children.map((child) => (
            <Node key={child.path} world={world} node={child} open={open} toggle={toggle} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}

function Node(props: {
  world: LoadedWorld;
  node: TreeNode;
  open: ReadonlySet<string>;
  toggle: (path: string) => void;
  depth: number;
}) {
  const { world, node, depth } = props;
  const selected = useGame((s) => node.kind === "file" && s.selectedId === node.buildingId);
  const lit = useGame((s) => node.kind === "file" && s.understood.has(node.buildingId));
  const seen = useGame((s) => node.kind === "file" && s.seen.has(node.buildingId));
  if (node.kind === "folder") return <Folder {...props} folder={node} />;
  const building = world.model.buildings.get(node.buildingId)!;
  const district = world.layout.districts.find((d) => d.id === building.districtId);
  return (
    <li>
      <button
        type="button"
        className={`tree-file${selected ? " selected" : ""}${lit ? " lit" : seen ? " seen" : ""}`}
        style={{ paddingLeft: 8 + depth * 12, "--neon": districtHue(district?.colorIndex ?? 0) } as React.CSSProperties}
        title={`${ROLE_INFO[building.role].name} · ${district?.name ?? ""}. Double-click to fly there.`}
        data-building={node.buildingId}
        onClick={() => useGame.getState().select(node.buildingId)}
        onDoubleClick={() => useGame.getState().goToBuilding(node.buildingId)}
      >
        <i aria-hidden="true" />
        <span>{node.name}</span>
      </button>
    </li>
  );
}

export function FileTree({ world }: { world: LoadedWorld }) {
  const isOpen = useGame((s) => s.filesOpen);
  const selectedId = useGame((s) => s.selectedId);
  const toggleFiles = useGame((s) => s.toggleFiles);
  const tree = useMemo(() => buildFileTree(world.model), [world]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set([tree.path]));
  const list = useRef<HTMLDivElement>(null);

  // Inspecting a building anywhere opens the tree down to its file.
  useEffect(() => {
    if (!selectedId || !isOpen) return;
    setOpen((current) => new Set([...current, ...foldersTo(tree, selectedId)]));
    const timer = setTimeout(() => {
      list.current
        ?.querySelector(`[data-building="${CSS.escape(selectedId)}"]`)
        ?.scrollIntoView({ block: "nearest" });
    }, 0);
    return () => clearTimeout(timer);
  }, [tree, selectedId, isOpen]);

  if (!isOpen) return null;
  const toggle = (path: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  return (
    <aside className="file-tree" aria-label="Files">
      <header>
        <h2>Files</h2>
        <button type="button" className="close" aria-label="Close files" onClick={toggleFiles}>
          ×
        </button>
      </header>
      <div className="tree-scroll" ref={list}>
        <ul>
          {tree.children.map((child) => (
            <Node key={child.path} world={world} node={child} open={open} toggle={toggle} depth={0} />
          ))}
        </ul>
      </div>
    </aside>
  );
}
