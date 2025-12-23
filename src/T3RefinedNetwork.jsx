import { useEffect, useMemo, useRef, useState } from "react";
import * as d3 from "d3";

export default function T3RefinedNetwork({
  API = "http://127.0.0.1:8000",
  width = 1100,
  height = 720,
  bundleBeta = 0.85,
  labelTopK = 80,
}) {
  const svgRef = useRef(null);

  const [graph, setGraph] = useState(null);
  const [err, setErr] = useState("");
  const [hoverId, setHoverId] = useState(null);

  useEffect(() => {
    let alive = true;
    setErr("");
    setGraph(null);

    fetch(`${API}/api/authors_graph`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((g) => alive && setGraph(g))
      .catch((e) => alive && setErr(String(e)));

    return () => {
      alive = false;
    };
  }, [API]);

  const prepared = useMemo(() => {
    if (!graph?.nodes?.length) return null;

    const nodes = graph.nodes.map((n) => ({
      ...n,
      id: String(n.id),
      name: String(n.name ?? ""),
      community: String(n.community ?? n.community_label ?? n.cluster ?? "NA"),
      weighted_degree: Number(n.weighted_degree ?? 0),
      degree: Number(n.degree ?? 0),
      is_dartmouth: Boolean(n.is_dartmouth),
    }));

    const nodeById = new Map(nodes.map((n) => [n.id, n]));

    const edgesRaw = (graph.edges ?? [])
      .map((e) => ({
        source: String(e.source),
        target: String(e.target),
        weight: Number(e.weight ?? 1),
      }))
      .filter((e) => nodeById.has(e.source) && nodeById.has(e.target) && e.source !== e.target);

    // De-duplicate undirected edges (keep max weight)
    const seen = new Map();
    for (const e of edgesRaw) {
      const a = e.source < e.target ? e.source : e.target;
      const b = e.source < e.target ? e.target : e.source;
      const k = `${a}__${b}`;
      const prev = seen.get(k);
      if (!prev || e.weight > prev.weight) seen.set(k, { source: a, target: b, weight: e.weight });
    }
    const edges = Array.from(seen.values());

    // Community ordering: Dartmouth-first, then by within-community weighted-degree mass (only affects ordering/colors)
    const commStats = d3.rollup(
      nodes,
      (arr) => ({
        n: arr.length,
        sumW: d3.sum(arr, (d) => d.weighted_degree),
        hasDart: arr.some((d) => d.is_dartmouth),
      }),
      (d) => d.community
    );

    const commOrder = Array.from(commStats.entries())
      .sort((a, b) => {
        const A = a[1],
          B = b[1];
        if (A.hasDart !== B.hasDart) return A.hasDart ? -1 : 1;
        if (B.sumW !== A.sumW) return B.sumW - A.sumW;
        return String(a[0]).localeCompare(String(b[0]));
      })
      .map((x) => x[0]);

    const commRank = new Map(commOrder.map((c, i) => [c, i]));

    nodes.sort((a, b) => {
      const ra = commRank.get(a.community) ?? 1e9;
      const rb = commRank.get(b.community) ?? 1e9;
      if (ra !== rb) return ra - rb;
      if (b.weighted_degree !== a.weighted_degree) return b.weighted_degree - a.weighted_degree;
      return a.name.localeCompare(b.name);
    });

    return { nodes, edges, nodeById, commOrder };
  }, [graph]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;

    const svg = d3.select(el);
    svg.selectAll("*").remove();

    const W = width;
    const H = height;
    svg.attr("viewBox", [0, 0, W, H]).style("background", "white");

    const cx = W / 2;
    const cy = H / 2 + 10;
    const R = Math.min(W, H) * 0.42;
    const rInner = R * 0.55;
    const labelR = R + 16;

    const header = svg.append("g").attr("transform", `translate(18, 20)`);
    header
      .append("text")
      .attr("x", 0)
      .attr("y", 0)
      .attr("fill", "#111")
      .attr("font-size", 18)
      .attr("font-weight", 700)
      .text("T3 Refined Network (Hierarchical Edge Bundling)");

    if (err) {
      header.append("text").attr("x", 0).attr("y", 22).attr("fill", "crimson").attr("font-size", 12).text(`Error: ${err}`);
      return;
    }
    if (!prepared) {
      header.append("text").attr("x", 0).attr("y", 22).attr("fill", "#666").attr("font-size", 12).text("Loading...");
      return;
    }

    const { nodes, edges, nodeById, commOrder } = prepared;

    header
      .append("text")
      .attr("x", 0)
      .attr("y", 22)
      .attr("fill", "#555")
      .attr("font-size", 12)
      .text(`Network: Author collaboration | nodes=${nodes.length}, edges=${edges.length}`);

    header
      .append("text")
      .attr("x", 0)
      .attr("y", 40)
      .attr("fill", "#555")
      .attr("font-size", 12)
      .text("Refinement: radial layout by community + hierarchical edge bundling; hover a node to highlight incident links.");

    // Tooltip
    const tip = d3
      .select(document.body)
      .append("div")
      .style("position", "fixed")
      .style("pointer-events", "none")
      .style("z-index", 9999)
      .style("background", "rgba(255,255,255,0.98)")
      .style("border", "1px solid #e8e8e8")
      .style("border-radius", "14px")
      .style("padding", "12px 14px")
      .style("box-shadow", "0 10px 30px rgba(0,0,0,0.12)")
      .style("font-size", "12px")
      .style("color", "#111")
      .style("opacity", 0);

    const cleanupTooltip = () => tip.remove();

    const byComm = d3.group(nodes, (d) => d.community);

    const rootObj = {
      name: "root",
      children: commOrder
        .filter((c) => byComm.has(c))
        .map((c) => ({
          name: c,
          children: byComm.get(c).map((a) => ({ name: a.id })),
        })),
    };

    const root = d3.hierarchy(rootObj, (d) => d.children);

    const cluster = d3.cluster().size([2 * Math.PI, R]);
    cluster(root);

    const leafById = new Map();
    root.leaves().forEach((ln) => {
      leafById.set(String(ln.data.name), ln);
    });

    const radialPoint = (angle, radius) => {
      const a = angle - Math.PI / 2;
      return [Math.cos(a) * radius, Math.sin(a) * radius];
    };

    const palette = d3.schemeTableau10.concat(d3.schemeSet3);
    const color = d3.scaleOrdinal(commOrder, palette.slice(0, Math.max(10, commOrder.length)));

    const bundleLine = d3
      .lineRadial()
      .curve(d3.curveBundle.beta(bundleBeta))
      .radius((d) => d.y)
      .angle((d) => d.x);

    const maxDepth = root.height || 1;
    root.each((n) => {
      const isLeaf = !n.children || n.children.length === 0;
      if (isLeaf) n._y2 = R;
      else n._y2 = (n.depth / maxDepth) * rInner;
    });

    const bundledPaths = edges
      .map((e) => {
        const s = leafById.get(e.source);
        const t = leafById.get(e.target);
        if (!s || !t) return null;
        const pts = s.path(t).map((p) => ({ x: p.x, y: p._y2 }));
        return {
          source: e.source,
          target: e.target,
          weight: e.weight,
          pts,
          sourceComm: nodeById.get(e.source)?.community ?? "NA",
        };
      })
      .filter(Boolean);

    const g = svg.append("g").attr("transform", `translate(${cx},${cy})`);

    const leaves = root.leaves();
    const leafAngle = new Map(leaves.map((ln) => [ln.data.name, ln.x]));

    const commRanges = [];
    for (const c of commOrder) {
      const arr = byComm.get(c);
      if (!arr?.length) continue;
      const angles = arr
        .map((a) => leafAngle.get(a.id))
        .filter((x) => x != null)
        .sort((a, b) => a - b);
      if (!angles.length) continue;
      commRanges.push({ community: c, a0: angles[0], a1: angles[angles.length - 1] });
    }

    const arc = d3
      .arc()
      .innerRadius(R + 3)
      .outerRadius(R + 10)
      .startAngle((d) => d.a0 - 0.008)
      .endAngle((d) => d.a1 + 0.008);

    g.append("g")
      .selectAll("path")
      .data(commRanges)
      .join("path")
      .attr("d", arc)
      .attr("fill", (d) => color(d.community))
      .attr("opacity", 0.35);

    const linkLayer = g.append("g").attr("fill", "none");

    const linksSel = linkLayer
      .selectAll("path")
      .data(bundledPaths)
      .join("path")
      .attr("d", (d) => bundleLine(d.pts))
      .attr("stroke", (d) => color(d.sourceComm))
      .attr("stroke-opacity", 0.10)
      .attr("stroke-width", (d) => (d.weight >= 3 ? 1.2 : 0.9));

    const nodeLayer = g.append("g");

    const leafDots = nodeLayer
      .selectAll("circle")
      .data(leaves)
      .join("circle")
      .attr("transform", (d) => {
        const [x, y] = radialPoint(d.x, R);
        return `translate(${x},${y})`;
      })
      .attr("r", (d) => {
        const id = String(d.data.name);
        const n = nodeById.get(id);
        return n?.is_dartmouth ? 2.4 : 1.8;
      })
      .attr("fill", (d) => {
        const id = String(d.data.name);
        const n = nodeById.get(id);
        return color(n?.community ?? "NA");
      })
      .attr("opacity", 0.85);

    // Labels: topK by degree (collaborators)
    const topIds = new Set(
      [...nodes]
        .sort((a, b) => b.degree - a.degree)
        .slice(0, Math.max(0, labelTopK))
        .map((d) => d.id)
    );

    const labelLayer = g.append("g");

    const labels = labelLayer
      .selectAll("text")
      .data(leaves.filter((ln) => topIds.has(String(ln.data.name))))
      .join("text")
      .attr("transform", (d) => {
        const [x, y] = radialPoint(d.x, labelR);
        const rotate = (d.x * 180) / Math.PI - 90;
        const flip = d.x > Math.PI ? 180 : 0;
        return `translate(${x},${y}) rotate(${rotate + flip})`;
      })
      .attr("text-anchor", (d) => (d.x > Math.PI ? "end" : "start"))
      .attr("alignment-baseline", "middle")
      .attr("font-size", 10.5)
      .attr("fill", "#333")
      .attr("opacity", 0.85)
      .text((d) => {
        const id = String(d.data.name);
        const n = nodeById.get(id);
        return n?.name ? n.name : id;
      });

    const setHighlight = (id) => {
      if (!id) {
        linksSel.attr("stroke-opacity", 0.10);
        leafDots.attr("opacity", 0.85);
        labels.attr("opacity", 0.85);
        return;
      }

      linksSel
        .attr("stroke-opacity", (d) => (d.source === id || d.target === id ? 0.55 : 0.03))
        .attr("stroke-width", (d) => (d.source === id || d.target === id ? 2.2 : d.weight >= 3 ? 1.2 : 0.9));

      leafDots.attr("opacity", (d) => (String(d.data.name) === id ? 1 : 0.25));
      labels.attr("opacity", (d) => (String(d.data.name) === id ? 1 : 0.20));
    };

    const showTip = (evt, id) => {
      const n = nodeById.get(id);
      if (!n) return;

      const fmtInt = (x) => (Number.isFinite(+x) ? d3.format(",")(+x) : "—");
      const fmtStr = (x) => (x == null || String(x).trim() === "" ? "—" : String(x));

      const institutions = Array.isArray(n.institutions) ? n.institutions.filter(Boolean) : [];
      const instMain = institutions[0] ? String(institutions[0]) : "";
      const instMore = institutions.slice(1, 4).map(String);
      const instMoreText = instMore.length ? instMore.join(" · ") : "";

      tip
        .html(`
          <div style="display:flex;flex-direction:column;gap:6px;min-width:260px;max-width:340px;">
            <div style="font-weight:800;font-size:14px;line-height:1.2;">
              ${escapeHtml(fmtStr(n.name || n.id))}
            </div>

            ${instMain ? `<div style="color:#555;line-height:1.25;">${escapeHtml(instMain)}</div>` : ""}

            ${instMoreText ? `<div style="color:#777;line-height:1.25;font-size:11px;">${escapeHtml(instMoreText)}</div>` : ""}

            <div style="margin-top:4px;border-top:1px solid #eee;padding-top:8px;display:grid;grid-template-columns:1fr 1fr;column-gap:14px;row-gap:6px;">
              <div style="color:#666;">Community</div>
              <div style="text-align:right;font-weight:600;">${escapeHtml(fmtStr(n.community))}</div>

              <div style="color:#666;">Degree (collaborators)</div>
              <div style="text-align:right;font-weight:600;">${fmtInt(n.degree)}</div>

              <div style="color:#666;">H-index</div>
              <div style="text-align:right;font-weight:600;">${fmtInt(n.h_index)}</div>

              <div style="color:#666;">Dartmouth</div>
              <div style="text-align:right;font-weight:700;">${n.is_dartmouth ? "Yes" : "No"}</div>
            </div>
          </div>
        `)
        .style("opacity", 1);

      const pad = 14;
      const x = Math.min(window.innerWidth - 360, evt.clientX + pad);
      const y = Math.min(window.innerHeight - 220, evt.clientY + pad);
      tip.style("left", `${x}px`).style("top", `${y}px`);
    };

    const hideTip = () => tip.style("opacity", 0);

    leafDots
      .on("mouseenter", (evt, d) => {
        const id = String(d.data.name);
        setHoverId(id);
        setHighlight(id);
        showTip(evt, id);
      })
      .on("mousemove", (evt, d) => {
        const id = String(d.data.name);
        showTip(evt, id);
      })
      .on("mouseleave", () => {
        setHoverId(null);
        setHighlight(null);
        hideTip();
      });

    labels
      .style("cursor", "default")
      .on("mouseenter", (evt, d) => {
        const id = String(d.data.name);
        setHoverId(id);
        setHighlight(id);
        showTip(evt, id);
      })
      .on("mousemove", (evt) => {
        if (hoverId) showTip(evt, hoverId);
      })
      .on("mouseleave", () => {
        setHoverId(null);
        setHighlight(null);
        hideTip();
      });

    // Legend (top-right)
    const legend = svg.append("g").attr("transform", `translate(${W - 18}, 20)`);
    legend
      .append("text")
      .attr("text-anchor", "end")
      .attr("x", 0)
      .attr("y", 0)
      .attr("fill", "#666")
      .attr("font-size", 12)
      .text(`labels: top ${labelTopK} by degree`);

    return () => {
      cleanupTooltip();
    };
  }, [prepared, err, width, height, bundleBeta, labelTopK, hoverId]);

  return <svg ref={svgRef} width={width} height={height} />;
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}