import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY } from "d3-force";

export type Entry = { id: string; label: string; source_location: string };
export type Connection = { source: string; target: string; relation: string };
export type Graph = { nodes: Entry[]; links: Connection[] };

export const kind = (id: string) => id.split(":", 1)[0];
export const title = (text: string) => text.replaceAll("-", " ").replace(/^./, letter => letter.toUpperCase());

const colors = ["#74b9fb", "#ffae70", "#b69bfa", "#5fd8be", "#f5d373", "#f897af"];
const unassigned = "notebook";

export function prepareGraph(graph: Graph) {
  const adjacency = new Map(graph.nodes.map(node => [node.id, new Set<string>()]));
  const links = graph.links.filter(link => adjacency.has(link.source) && adjacency.has(link.target));
  for (const { source, target } of links) {
    adjacency.get(source)?.add(target);
    adjacency.get(target)?.add(source);
  }

  // Assign records to the nearest course by recorded relationships.
  const courses = graph.nodes.filter(node => kind(node.id) === "course");
  const queue = courses.map(node => node.id);
  const membership = new Map(queue.map(id => [id, id]));
  for (const id of queue) {
    for (const neighbor of adjacency.get(id) ?? []) {
      if (membership.has(neighbor)) continue;
      membership.set(neighbor, membership.get(id) ?? unassigned);
      queue.push(neighbor);
    }
  }
  const communities = [...courses.map(node => ({ id: node.id, label: title(node.label) })),
    { id: unassigned, label: "Unlinked records" }].map((community, index) => ({
      ...community,
      color: colors[index % colors.length],
      count: 0,
    }));
  const byId = new Map(communities.map(group => [group.id, group]));
  const points = graph.nodes.map(entry => {
    const community = byId.get(membership.get(entry.id) ?? unassigned)!;
    community.count++;
    const degree = adjacency.get(entry.id)?.size ?? 0;
    return { ...entry, community, size: Math.min(23, 7 + Math.sqrt(degree) * 3), x: undefined as number | undefined, y: undefined as number | undefined };
  });
  const simulation = forceSimulation(points)
    .force("link", forceLink<typeof points[number], Connection>(links.map(link => ({ ...link }))).id(point => point.id).distance(58))
    .force("charge", forceManyBody().strength(-82))
    .force("collision", forceCollide<typeof points[number]>().radius(point => point.size / 2 + 8))
    .force("x", forceX(0).strength(0.032))
    .force("y", forceY(0).strength(0.032))
    .stop();
  simulation.tick(210);

  return {
    links,
    adjacency,
    points: points.map(point => ({ ...point, x: point.x ?? 0, y: point.y ?? 0 })),
    communities: communities.filter(group => group.count > 0),
  };
}

export function shortestPath(adjacency: Map<string, Set<string>>, start: string, end: string, visible: Set<string>): string[] {
  if (!visible.has(start) || !visible.has(end)) return [];
  const queue = [start];
  const previous = new Map<string, string | null>([[start, null]]);
  for (const id of queue) {
    if (id === end) {
      const path: string[] = [];
      for (let step: string | null = end; step !== null; step = previous.get(step) ?? null) path.push(step);
      return path.reverse();
    }
    for (const neighbor of adjacency.get(id) ?? []) {
      if (!visible.has(neighbor) || previous.has(neighbor)) continue;
      previous.set(neighbor, id);
      queue.push(neighbor);
    }
  }
  return [];
}
