// Milestone 1 placeholder page: lists the worlds and prints the generated
// city's numbers. The 3D scene replaces this in milestone 2.
import { parseGraph } from "./graph/load";
import { buildModel } from "./graph/model";
import { layoutWorld } from "./world/layout";

interface WorldInfo {
  name: string;
  path: string;
  available: boolean;
}

const app = document.getElementById("app")!;

function el(tag: string, text: string, className = ""): HTMLElement {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

async function showWorld(name: string): Promise<void> {
  const raw: unknown = await (await fetch(`/api/worlds/${encodeURIComponent(name)}/graph`)).json();
  const { graph, warnings } = parseGraph(raw, name);
  const model = buildModel(graph);
  const layout = layoutWorld(model);
  const lines = [
    `World: ${model.name} (${model.kind}, grouped by ${model.grouping})`,
    `City: ${Math.round(layout.bounds.w)} m across, tallest tower ${Math.round(layout.maxHeight)} m`,
    `Buildings: ${model.buildings.size}, links: ${model.links.length}, tour steps: ${model.tour.length}`,
    `Landmarks: ${[...model.buildings.values()].filter((b) => b.landmark).map((b) => b.node.name).join(", ")}`,
    "",
    ...model.districts.map(
      (d) => `  ${d.name}: ${d.buildingCount} buildings in ${d.blocks.length} blocks`,
    ),
    ...(warnings.length ? ["", "Warnings:", ...warnings.map((w) => `  ${w}`)] : []),
  ];
  app.querySelector("pre")?.remove();
  app.append(el("pre", lines.join("\n")));
}

async function main(): Promise<void> {
  const worlds = (await (await fetch("/api/worlds")).json()) as WorldInfo[];
  app.textContent = "";
  if (worlds.length === 0) app.append(el("p", "No worlds configured. Add one to worlds.json."));
  for (const world of worlds) {
    const row = el("p", "");
    if (world.available) {
      const link = el("a", world.name) as HTMLAnchorElement;
      link.href = "#";
      link.onclick = (event) => {
        event.preventDefault();
        void showWorld(world.name);
      };
      row.append(link, ` (${world.path})`);
    } else {
      row.append(el("span", `${world.name} (${world.path}): no knowledge graph found`, "off"));
    }
    app.append(row);
  }
  const first = worlds.find((w) => w.available);
  if (first) await showWorld(first.name);
}

void main();
