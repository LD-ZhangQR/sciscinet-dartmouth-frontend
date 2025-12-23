import { useEffect, useMemo, useState } from "react";
import ForceGraph from "./ForceGraph";
import T2Dashboard from "./T2Dashboard";
import T3RefinedNetwork from "./T3RefinedNetwork";

const API = "http://127.0.0.1:8000";

export default function App() {
  const [mode, setMode] = useState("papers");
  const [graph, setGraph] = useState(null);
  const [err, setErr] = useState("");

  const endpoint = useMemo(() => {
    if (mode === "papers") return "/api/papers_graph";
    if (mode === "authors") return "/api/authors_graph";
    return null;
  }, [mode]);

  useEffect(() => {
    let alive = true;
    setErr("");

    if (!endpoint) {
      setGraph(null);
      return () => {
        alive = false;
      };
    }

    setGraph(null);

    fetch(API + endpoint)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((g) => alive && setGraph(g))
      .catch((e) => alive && setErr(String(e)));

    return () => {
      alive = false;
    };
  }, [endpoint, API]);

  const maxNodes = mode === "papers" ? 450 : 700;
  const maxEdges = mode === "papers" ? 2500 : 6000;

  return (
    <div style={{ padding: 24, fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, Arial" }}>
      <h1 style={{ margin: 0 }}>SciSciNet Dartmouth Networks</h1>

      <div style={{ marginTop: 12, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <button
          onClick={() => setMode("papers")}
          style={{
            padding: "8px 12px",
            borderRadius: 8,
            border: "1px solid #ddd",
            background: mode === "papers" ? "#f2f2f2" : "white",
            cursor: "pointer",
          }}
        >
          Paper citation network
        </button>

        <button
          onClick={() => setMode("authors")}
          style={{
            padding: "8px 12px",
            borderRadius: 8,
            border: "1px solid #ddd",
            background: mode === "authors" ? "#f2f2f2" : "white",
            cursor: "pointer",
          }}
        >
          Author collaboration network
        </button>

        <button
          onClick={() => setMode("t2")}
          style={{
            padding: "8px 12px",
            borderRadius: 8,
            border: "1px solid #ddd",
            background: mode === "t2" ? "#f2f2f2" : "white",
            cursor: "pointer",
          }}
        >
          T2 dashboards
        </button>

        <button
          onClick={() => setMode("t3")}
          style={{
            padding: "8px 12px",
            borderRadius: 8,
            border: "1px solid #ddd",
            background: mode === "t3" ? "#f2f2f2" : "white",
            cursor: "pointer",
          }}
        >
          T3 refined network
        </button>

        <span style={{ marginLeft: 12, color: "#666" }}>
          {mode !== "t2" && mode !== "t3" && graph ? `nodes=${graph.nodes?.length ?? 0}, edges=${graph.edges?.length ?? 0}` : ""}
        </span>
      </div>

      {mode === "t2" ? (
        <T2Dashboard API={API} />
      ) : mode === "t3" ? (
        <div style={{ marginTop: 12, border: "1px solid #eee", borderRadius: 12, padding: 12 }}>
          <T3RefinedNetwork API={API} width={1100} height={720} bundleBeta={0.85} labelTopK={80} />
        </div>
      ) : (
        <>
          <div style={{ marginTop: 12, border: "1px solid #eee", borderRadius: 12, padding: 12 }}>
            <h2 style={{ margin: "0 0 8px 0" }}>
              {mode === "papers"
                ? "Paper citation network (CS @ Dartmouth, last 5 years)"
                : "Author collaboration network (CS @ Dartmouth, last 5 years)"}
            </h2>

            <div style={{ display: "flex", gap: 16, fontSize: 13, color: "#555", marginBottom: 8, flexWrap: "wrap" }}>
              <div>
                <b>Drag</b>: move nodes (pinned on release)
              </div>
              <div>
                <b>Double-click</b>: unpin node
              </div>
              <div>
                <b>Hover</b>: tooltip (clickable links)
              </div>
              <div>
                <b>Scroll</b>: zoom
              </div>
              <div>
                <b>Drag canvas</b>: pan
              </div>
            </div>

            <div
              style={{
                marginBottom: 10,
                padding: "10px 12px",
                border: "1px solid #eee",
                borderRadius: 10,
                background: "#fafafa",
                color: "#333",
                fontSize: 13,
                lineHeight: 1.55,
              }}
            >
              {mode === "papers" ? (
                <>
                  <div>
                    <b>Nodes</b> represent papers (DOI shown when available; otherwise the internal paper ID is shown).
                  </div>
                  <div>
                    Hover a node to see DOI, publication year, total citations, community label, and <b>degree (computed in the backend)</b>.
                  </div>
                  <div>
                    <b>Edges</b> represent citation links: <b>source = citing paper</b>, <b>target = cited paper</b>. Hover an edge to see “A cites B”.
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <b>Nodes</b> represent authors. Dartmouth-affiliated authors are rendered with higher opacity to highlight the Dartmouth-centric core.
                  </div>
                  <div>
                    Hover a node to see author name, affiliation(s), community label, <b>degree (computed in the backend)</b>, and H-index.
                  </div>
                  <div>
                    <b>Edges</b> represent co-authorship. The edge <b>weight</b> is the number of shared papers between two authors.
                  </div>
                </>
              )}
            </div>

            {err && <div style={{ color: "crimson" }}>Error: {err}</div>}
            {!graph && !err && <div>Loading...</div>}

            {graph && (
              <ForceGraph
                graph={graph}
                width={1100}
                height={650}
                maxNodes={maxNodes}
                maxEdges={maxEdges}
                dropIsolates={true}
                freezeAfterMs={900}
                showLabels={mode === "authors"}
                labelTopK={50}
              />
            )}
          </div>

          <div style={{ marginTop: 16, maxWidth: 1100, color: "#333", lineHeight: 1.6 }}>
            <h3 style={{ marginBottom: 6 }}>Scalability and performance</h3>
            <p style={{ marginTop: 0 }}>
              To keep the force-directed graph responsive in the browser, we do not render the full raw network. Instead, we downsample the visualization
              while preserving the most informative structure:
            </p>
            <ul style={{ margin: "6px 0 0 18px" }}>
              <li>
                <b>Core-first node selection</b>: we rank nodes by connectivity and keep a high-signal core set.
              </li>
              <li>
                <b>Neighborhood expansion</b>: we expand the core by adding 1-hop neighbors until reaching the node budget.
              </li>
              <li>
                <b>Edge capping</b>: we keep edges among retained nodes and keep the strongest edges when above budget.
              </li>
              <li>
                <b>Freeze after convergence</b>: the simulation is stopped after a short settling period to reduce CPU usage.
              </li>
            </ul>
          </div>
        </>
      )}
    </div>
  );
}