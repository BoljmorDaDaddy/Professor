import { useEffect, useMemo, useState } from "react";
import { Background, Controls, ReactFlow, type Edge, type Node } from "@xyflow/react";
import "@xyflow/react/dist/style.css";

type Concept = {
  id: string;
  title: string;
  prerequisites: string[];
  state: string;
  score: number | null;
  evidence_count: number;
};

export function Curriculum({ subjectId, refreshKey }: { subjectId: string; refreshKey: number }) {
  const [concepts, setConcepts] = useState<Concept[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [recommended, setRecommended] = useState<string[]>([]);
  const [selected, setSelected] = useState<Concept | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/v1/subjects/${subjectId}/graph`)
      .then((response) => response.json())
      .then((graph) => {
        setConcepts(graph.nodes);
        setRecommended(graph.recommended_topics);
        setEdges(graph.edges.map((edge: Edge & { id?: string }) => ({ ...edge, id: `${edge.source}-${edge.target}` })));
      })
      .catch(() => setError("The curriculum graph could not be loaded."));
  }, [subjectId, refreshKey]);

  const nodes = useMemo<Node[]>(() => {
    const depths = new Map<string, number>();
    const depth = (id: string): number => {
      if (depths.has(id)) return depths.get(id)!;
      const concept = concepts.find((item) => item.id === id);
      const value = !concept?.prerequisites.length ? 0 : 1 + Math.max(...concept.prerequisites.map(depth));
      depths.set(id, value);
      return value;
    };
    const rows = new Map<number, number>();
    return concepts.map((concept) => {
      const level = depth(concept.id);
      const row = rows.get(level) ?? 0;
      rows.set(level, row + 1);
      const mastered = concept.state === "mastered";
      return {
        id: concept.id,
        position: { x: level * 245, y: row * 105 },
        data: { label: `${concept.title}${concept.score !== null ? ` · ${concept.score}%` : ""}` },
        style: {
          width: 190,
          border: `1px solid ${mastered ? "#80c5b2" : recommended.includes(concept.id) ? "#daa856" : "#415066"}`,
          background: mastered ? "#183a34" : recommended.includes(concept.id) ? "#3b3327" : "#202735",
          color: "#e2e6ee",
          borderRadius: 7,
          fontSize: 12,
        },
      };
    });
  }, [concepts, recommended]);

  return (
    <section className="curriculum-view">
      <span className="eyebrow">Adaptive curriculum</span>
      <h1>Prerequisite map</h1>
      <p className="lesson-summary">Recommendations come from assessed evidence. Reading a lesson never colors a concept as mastered.</p>
      <div className="graph-legend"><span className="recommended">Recommended next</span><span className="mastered">Mastered</span><span>Developing / unknown</span></div>
      <div className="concept-graph" aria-label="Interactive prerequisite graph">
        <ReactFlow className="dark" nodes={nodes} edges={edges} fitView nodesDraggable={false} nodesConnectable={false} onNodeClick={(_, node) => setSelected(concepts.find((concept) => concept.id === node.id) ?? null)}>
          <Background color="#415066" gap={20} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      {error && <p className="error-message">{error}</p>}
      {selected && <article className="concept-detail"><span className="eyebrow">{selected.state}</span><h2>{selected.title}</h2><p>Score: {selected.score === null ? "No assessed evidence" : `${selected.score}%`} · Evidence records: {selected.evidence_count}</p><p>Prerequisites: {selected.prerequisites.join(", ") || "None"}</p></article>}
      <details className="concept-list"><summary>Accessible concept list</summary><ul>{concepts.map((concept) => <li key={concept.id}><strong>{concept.title}</strong> — {concept.state}{concept.score !== null ? `, ${concept.score}%` : ""}</li>)}</ul></details>
    </section>
  );
}
