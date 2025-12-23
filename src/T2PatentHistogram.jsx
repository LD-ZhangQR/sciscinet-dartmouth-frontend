import { useEffect, useMemo, useRef } from "react";
import * as d3 from "d3";

export default function T2PatentHistogram({ year, values = [], width = 520, height = 320 }) {
  const svgRef = useRef(null);

  const cleanValues = useMemo(() => {
    const v = (values ?? [])
      .map((x) => Number(x))
      .filter((x) => Number.isFinite(x) && x >= 0);

    return v;
  }, [values]);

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

    // Empty case
    if (!cleanValues.length) {
      g.append("rect").attr("x", 0).attr("y", 0).attr("width", innerW).attr("height", innerH).attr("fill", "#fafafa").attr("stroke", "#eee");
      g.append("text")
        .attr("x", innerW / 2)
        .attr("y", innerH / 2)
        .attr("text-anchor", "middle")
        .attr("fill", "#666")
        .attr("font-size", 12)
        .text("No papers in selected year (empty Patent_Count list)");
      return;
    }

    // Heavy tail handling: cap x-axis to 99th percentile to keep bins readable
    const sorted = [...cleanValues].sort((a, b) => a - b);
    const p99 = d3.quantileSorted(sorted, 0.99) ?? d3.max(sorted) ?? 0;
    const xMax = Math.max(1, Math.ceil(p99));

    const x = d3.scaleLinear().domain([0, xMax]).nice().range([0, innerW]);

    // Use ~20 bins by default
    const binGen = d3
      .bin()
      .domain(x.domain())
      .thresholds(x.ticks(20));

    const bins = binGen(cleanValues.filter((v) => v <= xMax));

    // Count overflow (>xMax) and show as a note (not a bin)
    const overflow = cleanValues.length - bins.reduce((acc, b) => acc + b.length, 0);

    const yMax = d3.max(bins, (b) => b.length) ?? 0;
    const y = d3.scaleLinear().domain([0, Math.max(1, yMax)]).nice().range([innerH, 0]);

    const tickVals = d3.range(0, xMax + 1, 1);

    const xAxis = d3
        .axisBottom(x)
        .tickValues(tickVals)
        .tickFormat(d3.format("d"))
        .tickSizeOuter(0);
    const yAxis = d3.axisLeft(y).ticks(5).tickSizeOuter(0);

    g.append("g")
      .attr("transform", `translate(0,${innerH})`)
      .call(xAxis)
      .call((sel) => sel.selectAll("text").attr("font-size", 11).attr("fill", "#333"));

    g.append("g").call(yAxis).call((sel) => sel.selectAll("text").attr("font-size", 11).attr("fill", "#333"));

    g.append("text")
      .attr("x", -margin.left + 6)
      .attr("y", -2)
      .attr("fill", "#666")
      .attr("font-size", 11)
      .text("count");

    g.append("text")
      .attr("x", innerW)
      .attr("y", innerH + 30)
      .attr("text-anchor", "end")
      .attr("fill", "#666")
      .attr("font-size", 11)
      .text("Patent_Count (patent_count)");

    // Bars
    g.append("g")
      .selectAll("rect")
      .data(bins)
      .join("rect")
      .attr("x", (d) => x(d.x0) + 1)
      .attr("y", (d) => y(d.length))
      .attr("width", (d) => Math.max(0, x(d.x1) - x(d.x0) - 2))
      .attr("height", (d) => innerH - y(d.length))
      .attr("fill", "#999")
      .attr("fill-opacity", 0.6)
      .attr("rx", 3);

    // Caption / overflow note
    const title = year != null ? `Year: ${year}` : "Year: NA";
    g.append("text").attr("x", 0).attr("y", innerH + 30).attr("fill", "#666").attr("font-size", 11).text(title);

    if (overflow > 0) {
      g.append("text")
        .attr("x", 0)
        .attr("y", 12)
        .attr("fill", "#666")
        .attr("font-size", 11)
        .text(`Note: ${overflow} values > ${xMax} are clipped at 99th percentile for readability`);
    }
  }, [cleanValues, year, width, height]);

  return <svg ref={svgRef} width={width} height={height} />;
}