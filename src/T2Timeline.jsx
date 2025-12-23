import { useEffect, useMemo, useRef } from "react";
import * as d3 from "d3";

export default function T2Timeline({ data = [], selectedYear, onSelectYear, width = 520, height = 320 }) {
  const svgRef = useRef(null);

  const rows = useMemo(() => {
    // Expect: [{year: 2016, paper_count: 12}, ...] 10 years
    return (data ?? [])
      .filter((d) => d && d.year != null)
      .map((d) => ({
        year: Number(d.year),
        paper_count: Number(d.paper_count ?? 0),
      }))
      .sort((a, b) => a.year - b.year);
  }, [data]);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;

    const svg = d3.select(el);
    svg.selectAll("*").remove();

    const margin = { top: 10, right: 10, bottom: 34, left: 52 };
    const W = width;
    const H = height;
    const innerW = W - margin.left - margin.right;
    const innerH = H - margin.top - margin.bottom;

    svg.attr("viewBox", [0, 0, W, H]).style("background", "white");

    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    // If empty, show placeholder
    if (!rows.length) {
      g.append("text")
        .attr("x", innerW / 2)
        .attr("y", innerH / 2)
        .attr("text-anchor", "middle")
        .attr("fill", "#666")
        .attr("font-size", 12)
        .text("No data");
      return;
    }

    const years = rows.map((d) => d.year);
    const yMax = d3.max(rows, (d) => d.paper_count) ?? 0;

    const x = d3
      .scaleBand()
      .domain(years.map(String))
      .range([0, innerW])
      .padding(0.18);

    const y = d3.scaleLinear().domain([0, Math.max(1, yMax)]).nice().range([innerH, 0]);

    // axes
    const xAxis = d3.axisBottom(x).tickSizeOuter(0);
    const yAxis = d3.axisLeft(y).ticks(5).tickSizeOuter(0);

    g.append("g")
      .attr("transform", `translate(0,${innerH})`)
      .call(xAxis)
      .call((sel) => sel.selectAll("text").attr("font-size", 11).attr("fill", "#333"));

    g.append("g").call(yAxis).call((sel) => sel.selectAll("text").attr("font-size", 11).attr("fill", "#333"));

    // y label
    g.append("text")
      .attr("x", -margin.left + 6)
      .attr("y", -2)
      .attr("fill", "#666")
      .attr("font-size", 11)
      .text("# papers");

    // bars
    const bars = g
      .append("g")
      .selectAll("rect")
      .data(rows, (d) => d.year)
      .join("rect")
      .attr("x", (d) => x(String(d.year)))
      .attr("y", (d) => y(d.paper_count))
      .attr("width", x.bandwidth())
      .attr("height", (d) => innerH - y(d.paper_count))
      .attr("rx", 4)
      .attr("cursor", "pointer")
      .attr("fill", (d) => (selectedYear != null && d.year === selectedYear ? "#111" : "#999"))
      .attr("fill-opacity", (d) => (selectedYear != null && d.year === selectedYear ? 0.9 : 0.55));

    // hover tooltip (simple)
    const tip = g.append("g").style("pointer-events", "none").style("display", "none");
    tip.append("rect").attr("fill", "white").attr("stroke", "#ddd").attr("rx", 8).attr("ry", 8).attr("opacity", 0.98);
    const tipText = tip.append("text").attr("fill", "#111").attr("font-size", 12);

    const showTip = (event, d) => {
      tip.style("display", null);

      tipText.selectAll("*").remove();
      tipText.append("tspan").text(String(d.year)).attr("x", 10).attr("dy", 14);
      tipText.append("tspan").text(`papers: ${d.paper_count}`).attr("x", 10).attr("dy", 16);

      const bbox = tipText.node().getBBox();
      tip.select("rect").attr("x", 0).attr("y", 0).attr("width", bbox.width + 20).attr("height", bbox.height + 14);

      const [mx, my] = d3.pointer(event, g.node());
      const tx = Math.min(innerW - (bbox.width + 20), Math.max(0, mx + 10));
      const ty = Math.min(innerH - (bbox.height + 14), Math.max(0, my - (bbox.height + 18)));

      tip.attr("transform", `translate(${tx},${ty})`);
      tipText.attr("transform", `translate(0,0)`);
    };

    bars
      .on("mouseenter", (event, d) => showTip(event, d))
      .on("mousemove", (event, d) => showTip(event, d))
      .on("mouseleave", () => tip.style("display", "none"))
      .on("click", (event, d) => {
        if (onSelectYear) onSelectYear(d.year);
      });

    // highlight line for selected year (optional)
    if (selectedYear != null) {
      const bandX = x(String(selectedYear));
      if (bandX != null) {
        g.append("rect")
          .attr("x", bandX - 2)
          .attr("y", 0)
          .attr("width", x.bandwidth() + 4)
          .attr("height", innerH)
          .attr("fill", "none")
          .attr("stroke", "#111")
          .attr("stroke-width", 1.2)
          .attr("rx", 6)
          .attr("pointer-events", "none");
      }
    }
  }, [rows, selectedYear, onSelectYear, width, height]);

  return <svg ref={svgRef} width={width} height={height} />;
}