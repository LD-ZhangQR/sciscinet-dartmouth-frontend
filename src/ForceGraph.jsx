import { useEffect, useMemo, useRef } from "react";
import * as d3 from "d3";

/**
 * Preprocess strategy:
 * 1) Rank nodes
 * 2) Keep a "core" set of top nodes
 *    - For AUTHORS: prefer Dartmouth nodes in the core
 * 3) Expand by including 1-hop neighbors (to avoid sparse-looking graphs)
 * 4) Keep edges among kept nodes, optionally cap by strongest weights
 */
function preprocessGraph(graph, opts) {
  const { maxNodes = 600, dropIsolates = true, maxEdges = Infinity, neighborHop = 1, coreFrac = 0.6 } = opts || {};
  if (!graph?.nodes?.length) return { ...graph, nodes: [], edges: [] };

  const edges0 = graph.edges || [];

  // Fallback degree from edges
  const degFallback = new Map();
  for (const e of edges0) {
    degFallback.set(e.source, (degFallback.get(e.source) || 0) + 1);
    degFallback.set(e.target, (degFallback.get(e.target) || 0) + 1);
  }
  const degreeOf = (n) => (n.degree ?? degFallback.get(n.id) ?? 0);

  // Optionally drop isolates
  let nodes0 = graph.nodes;
  if (dropIsolates) nodes0 = nodes0.filter((n) => degreeOf(n) > 0);

  // Robust type detection
  const looksLikePaper = (n) => n.year != null || n.citation_count != null || n.doi != null;
  const looksLikeAuthor = (n) => n.is_dartmouth != null || n.name != null || n.h_index != null || n.productivity != null;
  const isPaper = nodes0.some(looksLikePaper) && !nodes0.some(looksLikeAuthor);

  // Rank nodes
  const ranked = [...nodes0].sort((a, b) => {
    if (!isPaper) {
      const ad = a.is_dartmouth === true ? 1 : 0;
      const bd = b.is_dartmouth === true ? 1 : 0;
      if (bd !== ad) return bd - ad;
    }
    const da = degreeOf(a);
    const db = degreeOf(b);
    if (db !== da) return db - da;

    const ca = a.citation_count ?? 0;
    const cb = b.citation_count ?? 0;
    return cb - ca;
  });

  const coreSize = Math.max(1, Math.floor(maxNodes * coreFrac));
  const keep = new Set();

  // Core selection
  if (!isPaper) {
    const dart = ranked.filter((n) => n.is_dartmouth === true);
    for (const n of dart.slice(0, coreSize)) keep.add(n.id);

    if (keep.size < coreSize) {
      for (const n of ranked) {
        if (keep.size >= coreSize) break;
        keep.add(n.id);
      }
    }
  } else {
    for (const n of ranked.slice(0, coreSize)) keep.add(n.id);
  }

  // Build adjacency for neighbor expansion (undirected for viz)
  const adj = new Map();
  for (const e of edges0) {
    if (!adj.has(e.source)) adj.set(e.source, new Set());
    if (!adj.has(e.target)) adj.set(e.target, new Set());
    adj.get(e.source).add(e.target);
    adj.get(e.target).add(e.source);
  }

  // Expand by neighbors
  if (neighborHop >= 1) {
    const queue = [...keep];
    let qi = 0;

    while (qi < queue.length && keep.size < maxNodes) {
      const u = queue[qi++];
      const ns = adj.get(u);
      if (!ns) continue;

      for (const v of ns) {
        if (keep.size >= maxNodes) break;
        if (!keep.has(v)) {
          keep.add(v);
          queue.push(v);
        }
      }
    }
  }

  const nodesKept = ranked.filter((n) => keep.has(n.id));
  let edgesKept = edges0.filter((e) => keep.has(e.source) && keep.has(e.target));

  // Cap edges by strongest weights if needed
  if (Number.isFinite(maxEdges) && edgesKept.length > maxEdges) {
    edgesKept = [...edgesKept].sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)).slice(0, maxEdges);
  }

  return { ...graph, nodes: nodesKept, edges: edgesKept };
}

// --- DOI helpers ---
function normalizeDoi(v) {
  if (!v) return "";
  let s = String(v).trim();
  if (!s) return "";
  s = s.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  s = s.replace(/^doi:\s*/i, "");
  return s;
}
function doiUrlFromValue(v) {
  const doi = normalizeDoi(v);
  return doi ? `https://doi.org/${doi}` : "";
}

// --- Safe HTML helper (prevents tooltip HTML breakage) ---
function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export default function ForceGraph({
  graph,
  width = 1100,
  height = 650,
  maxNodes = 600,
  dropIsolates = true,
  maxEdges = Infinity,
  freezeAfterMs = 0,
  showLabels = false,
  labelTopK = 40,
}) {
  const svgRef = useRef(null);
  const tooltipRef = useRef(null);

  const g = useMemo(
    () =>
      preprocessGraph(graph, {
        maxNodes,
        dropIsolates,
        maxEdges,
        neighborHop: 1,
        coreFrac: 0.6,
      }),
    [graph, maxNodes, dropIsolates, maxEdges]
  );

  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl || !g?.nodes?.length) return;

    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();

    const tooltip = d3.select(tooltipRef.current);
    if (tooltip.empty()) return;

    const nodes = g.nodes.map((d) => ({ ...d }));
    const links = (g.edges || []).map((d) => ({ ...d }));

    // Type detection for rendering
    const looksLikePaper = (n) => n.year != null || n.citation_count != null || n.doi != null;
    const looksLikeAuthor = (n) => n.is_dartmouth != null || n.name != null || n.h_index != null || n.productivity != null;
    const isPaper = nodes.some(looksLikePaper) && !nodes.some(looksLikeAuthor);

    // Node lookup (for DOI/name on edges)
    const nodeById = new Map(nodes.map((n) => [String(n.id), n]));

    // Author label (name + id)
    const id2name = new Map();
    for (const n of nodes) if (n.name) id2name.set(String(n.id), n.name);
    const fmtAuthor = (id) => {
      const sid = String(id);
      const nm = id2name.get(sid);
      return nm ? `${nm} (${sid})` : sid;
    };

    // Paper label (prefer DOI, fallback to id)
    const fmtPaper = (id) => {
      const sid = String(id);
      const n = nodeById.get(sid);
      if (!n) return sid;
      const doi = normalizeDoi(n.doi);
      return doi ? doi : sid;
    };

    // Degree (backend only)
    const degreeBackend = (n) => (n.degree ?? 0);

    // Node size (kept as-is: papers by citation_count; authors by backend degree)
    const sizeValue = (n) => (isPaper ? (n.citation_count ?? 0) : degreeBackend(n));
    const sizeVals = nodes.map(sizeValue);
    const sMin = Math.min(...sizeVals);
    const sMax = Math.max(...sizeVals);

    const rScale = d3
      .scaleSqrt()
      .domain(sMin === sMax ? [0, sMax || 1] : [sMin, sMax || 1])
      .range([3, 16]);

    // Community coloring
    const communities = Array.from(new Set(nodes.map((n) => n.community).filter((v) => v != null))).sort(
      (a, b) => Number(a) - Number(b)
    );

    const palette =
      communities.length <= 10 ? d3.schemeTableau10 : d3.quantize(d3.interpolateRainbow, Math.max(communities.length, 12));

    const commColor = d3.scaleOrdinal().domain(communities).range(palette);
    const nodeFill = (n) => (n.community == null ? "#666" : commColor(n.community));

    // Opacity: authors highlight Dartmouth
    const nodeOpacity = (n) => {
      if (isPaper) return 0.95;
      if (n.is_dartmouth === true) return 1.0;
      return 0.22;
    };

    // Canvas
    svg.attr("viewBox", [0, 0, width, height]).style("background", "white");

    // Zoom/Pan
    const container = svg.append("g");
    svg.call(
      d3
        .zoom()
        .scaleExtent([0.2, 4])
        .on("zoom", (event) => container.attr("transform", event.transform))
    );

    // Links
    const link = container
      .append("g")
      .attr("stroke", "#999")
      .attr("stroke-opacity", 0.18)
      .selectAll("line")
      .data(links)
      .join("line")
      .attr("stroke-width", (d) => (d.weight ? Math.min(3, 0.6 + 0.3 * Math.log1p(d.weight)) : 1));

    // Nodes
    const node = container
      .append("g")
      .attr("stroke", "#fff")
      .attr("stroke-width", 1)
      .selectAll("circle")
      .data(nodes)
      .join("circle")
      .attr("r", (d) => rScale(sizeValue(d)))
      .attr("fill", (d) => nodeFill(d))
      .attr("fill-opacity", (d) => nodeOpacity(d));

    // Labels (authors only)
    let labels = null;
    if (showLabels && !isPaper) {
      const top = [...nodes]
        .filter((d) => d.name)
        .sort((a, b) => degreeBackend(b) - degreeBackend(a))
        .slice(0, labelTopK);

      const topSet = new Set(top.map((d) => d.id));

      labels = container
        .append("g")
        .selectAll("text")
        .data(nodes.filter((d) => topSet.has(d.id)))
        .join("text")
        .text((d) => d.name)
        .attr("font-size", 11)
        .attr("font-family", "system-ui, -apple-system, Segoe UI, Roboto, Arial")
        .attr("fill", "#111")
        .attr("opacity", (d) => (d.is_dartmouth ? 0.95 : 0.55))
        .attr("pointer-events", "none");
    }

    // Simulation
    const sim = d3
      .forceSimulation(nodes)
      .force(
        "link",
        d3
          .forceLink(links)
          .id((d) => d.id)
          .distance(isPaper ? 55 : 35)
          .strength(isPaper ? 0.45 : 0.78)
      )
      .force("charge", d3.forceManyBody().strength(isPaper ? -160 : -120))
      .force("center", d3.forceCenter(width / 2, height / 2))
      .force("collision", d3.forceCollide((d) => rScale(sizeValue(d)) + 2));

    sim.alpha(1).alphaDecay(0.03);

    sim.on("tick", () => {
      link
        .attr("x1", (d) => d.source.x)
        .attr("y1", (d) => d.source.y)
        .attr("x2", (d) => d.target.x)
        .attr("y2", (d) => d.target.y);

      node.attr("cx", (d) => d.x).attr("cy", (d) => d.y);
      if (labels) labels.attr("x", (d) => d.x + 6).attr("y", (d) => d.y + 3);
    });

    // Drag: pin on release; double-click unpin
    function dragstarted(event, d) {
      if (!event.active) sim.alphaTarget(0.3).restart();
      d.fx = d.x;
      d.fy = d.y;
    }
    function dragged(event, d) {
      d.fx = event.x;
      d.fy = event.y;
    }
    function dragended(event, d) {
      if (!event.active) sim.alphaTarget(0);
      d.fx = event.x;
      d.fy = event.y;
    }
    node.call(d3.drag().on("start", dragstarted).on("drag", dragged).on("end", dragended));
    node.on("dblclick", (event, d) => {
      d.fx = null;
      d.fy = null;
    });

    // -------------------------
    // Clickable tooltip behavior
    // -------------------------
    let hideTimer = null;

    const showTip = (html) => {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      tooltip.style("display", "block").html(html);
    };

    const moveTip = (x, y) => {
      tooltip.style("left", `${x + 12}px`).style("top", `${y + 12}px`);
    };

    const scheduleHide = (delayMs = 180) => {
      if (hideTimer) clearTimeout(hideTimer);
      hideTimer = setTimeout(() => {
        tooltip.style("display", "none");
        hideTimer = null;
      }, delayMs);
    };

    const hideTipNow = () => {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
      tooltip.style("display", "none");
    };

    tooltip
      .on("mouseenter", () => {
        if (hideTimer) {
          clearTimeout(hideTimer);
          hideTimer = null;
        }
      })
      .on("mouseleave", () => {
        hideTipNow();
      });

    // -------------------------
    // Node tooltip
    // -------------------------
    node
      .on("mouseenter", (event, d) => {
        if (isPaper) {
          const doiShort = normalizeDoi(d.doi);
          const doiLink = doiUrlFromValue(d.doi);

          const html = `
            <div><b>Paper</b></div>
            <div><b>Paper ID</b>: ${esc(d.id)}</div>
            ${
              doiShort && doiLink
                ? `<div><b>DOI</b>: <a href="${esc(doiLink)}" target="_blank" rel="noreferrer">${esc(doiShort)}</a></div>`
                : doiShort
                ? `<div><b>DOI</b>: ${esc(doiShort)}</div>`
                : ""
            }
            ${d.year != null ? `<div><b>Year</b>: ${esc(d.year)}</div>` : ""}
            <div><b>Total citations</b>: ${esc(d.citation_count ?? 0)}</div>
            <div><b>Community ID</b>: ${esc(d.community ?? "NA")}</div>
            <div><b>Degree</b>: ${esc(degreeBackend(d))}</div>
          `;
          showTip(html);
        } else {
          const aff =
            d.institutions?.length
              ? d.institutions.slice(0, 3).join(" | ") + (d.institutions.length > 3 ? " | ..." : "")
              : "";

          const html = `
            <div><b>Author</b></div>
            ${d.name ? `<div><b>Name</b>: ${esc(d.name)}</div>` : ""}
            <div><b>Author ID</b>: ${esc(d.id)}</div>
            ${d.is_dartmouth != null ? `<div><b>Dartmouth affiliated</b>: ${esc(d.is_dartmouth)}</div>` : ""}
            <div><b>Community ID</b>: ${esc(d.community ?? "NA")}</div>
            <div><b>Degree</b>: ${esc(degreeBackend(d))}</div>
            ${d.h_index != null ? `<div><b>H-index</b>: ${esc(d.h_index)}</div>` : ""}
            ${aff ? `<div><b>Affiliations</b>: ${esc(aff)}</div>` : ""}
          `;
          showTip(html);
        }

        moveTip(event.pageX, event.pageY);
      })
      .on("mousemove", (event) => moveTip(event.pageX, event.pageY))
      .on("mouseleave", () => scheduleHide(180));

    // -------------------------
    // Edge tooltip
    // -------------------------
    link
      .on("mouseenter", (event, d) => {
        const s = typeof d.source === "object" ? d.source.id : d.source;
        const t = typeof d.target === "object" ? d.target.id : d.target;

        if (isPaper) {
          const sTxt = fmtPaper(s);
          const tTxt = fmtPaper(t);
          const html = `
            <div><b>Citation</b></div>
            <div><b>${esc(sTxt)}</b> cites <b>${esc(tTxt)}</b></div>
            <div style="color:#666;">(source = citing, target = cited)</div>
          `;
          showTip(html);
        } else {
          const sTxt = fmtAuthor(s);
          const tTxt = fmtAuthor(t);
          const html = `
            <div><b>Co-authorship</b></div>
            <div>${esc(sTxt)}</div>
            <div>${esc(tTxt)}</div>
            ${d.weight != null ? `<div><b>Shared papers</b>: ${esc(d.weight)}</div>` : ""}
          `;
          showTip(html);
        }

        moveTip(event.pageX, event.pageY);
      })
      .on("mousemove", (event) => moveTip(event.pageX, event.pageY))
      .on("mouseleave", () => scheduleHide(180));

    // Optional freeze
    let freezeTimer = null;
    if (freezeAfterMs && freezeAfterMs > 0) freezeTimer = setTimeout(() => sim.stop(), freezeAfterMs);

    return () => {
      if (freezeTimer) clearTimeout(freezeTimer);
      sim.stop();
      hideTipNow();
    };
  }, [g, width, height, freezeAfterMs, showLabels, labelTopK]);

  return (
    <div style={{ position: "relative" }}>
      <svg ref={svgRef} width={width} height={height} />
      <div
        ref={tooltipRef}
        style={{
          position: "fixed",
          display: "none",
          pointerEvents: "auto",
          background: "rgba(255,255,255,0.98)",
          border: "1px solid #ddd",
          borderRadius: 10,
          padding: "8px 10px",
          fontSize: 12,
          color: "#111",
          boxShadow: "0 8px 24px rgba(0,0,0,0.12)",
          maxWidth: 520,
          lineHeight: 1.35,
          zIndex: 9999,
        }}
      />
    </div>
  );
}