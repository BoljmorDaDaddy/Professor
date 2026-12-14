import { useEffect, useId, useState } from "react";

export function MermaidDiagram({ source }: { source: string }) {
  const id = useId().replaceAll(":", "");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setSvg("");
    setError("");
    import("mermaid")
      .then(({ default: mermaid }) => {
        mermaid.initialize({ startOnLoad: false, securityLevel: "sandbox", theme: "dark", darkMode: true });
        return mermaid.render(`diagram-${id}`, source);
      })
      .then(({ svg }) => active && setSvg(svg))
      .catch(() => active && setError("The generated diagram did not pass Mermaid validation."));
    return () => {
      active = false;
    };
  }, [id, source]);

  if (error) return <pre className="diagram-error">{error}\n{source}</pre>;
  if (!svg) return <p className="muted">Validating diagram…</p>;
  return <div className="diagram" dangerouslySetInnerHTML={{ __html: svg }} />;
}
