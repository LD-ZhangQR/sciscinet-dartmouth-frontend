import { useEffect, useMemo, useState } from "react";
import T2Timeline from "./T2Timeline";
import T2PatentHistogram from "./T2PatentHistogram";

export default function T2Dashboard({ API = "http://127.0.0.1:8000" }) {
  const [timeline, setTimeline] = useState(null);
  const [patentsByYear, setPatentsByYear] = useState(null);
  const [selectedYear, setSelectedYear] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    let alive = true;
    setErr("");

    Promise.all([
      fetch(`${API}/api/t2_timeline`).then((r) => {
        if (!r.ok) throw new Error(`t2_timeline HTTP ${r.status}`);
        return r.json();
      }),
      fetch(`${API}/api/t2_patent_counts_by_year`).then((r) => {
        if (!r.ok) throw new Error(`t2_patent_counts_by_year HTTP ${r.status}`);
        return r.json();
      }),
    ])
      .then(([t, p]) => {
        if (!alive) return;
        setTimeline(t);
        setPatentsByYear(p);

        // default: latest year in timeline (even if 0 papers)
        const years = (t?.data ?? []).map((d) => d.year).filter((v) => v != null);
        if (years.length) setSelectedYear(Math.max(...years));
      })
      .catch((e) => {
        if (!alive) return;
        setErr(String(e));
      });

    return () => {
      alive = false;
    };
  }, [API]);

  const patentListForSelectedYear = useMemo(() => {
    if (!patentsByYear?.data || selectedYear == null) return [];
    return patentsByYear.data[String(selectedYear)] ?? [];
  }, [patentsByYear, selectedYear]);

  const paperCountForSelectedYear = useMemo(() => {
    if (!timeline?.data || selectedYear == null) return 0;
    const row = timeline.data.find((d) => d.year === selectedYear);
    return row?.paper_count ?? 0;
  }, [timeline, selectedYear]);

  return (
    <div style={{ marginTop: 12, border: "1px solid #eee", borderRadius: 12, padding: 12 }}>
      <h2 style={{ margin: "0 0 8px 0" }}>T2 Dashboards (D3.js)</h2>

      <div style={{ fontSize: 13, color: "#555", marginBottom: 10, lineHeight: 1.6 }}>
        <div>
          <b>Timeline</b>: CS-related papers at Dartmouth over the past 10 years.
        </div>
        <div>
          <b>Histogram</b>: Patent_Count (<code>patent_count</code>) distribution for papers from the selected year.
        </div>
        <div>
          <b>Interaction</b>: Click a year bar in the timeline to update the histogram.
        </div>
      </div>

      {err && <div style={{ color: "crimson" }}>Error: {err}</div>}
      {!timeline || !patentsByYear ? <div>Loading...</div> : null}

      {timeline && patentsByYear && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div style={{ border: "1px solid #eee", borderRadius: 10, padding: 10 }}>
            <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginBottom: 6 }}>
              <h3 style={{ margin: 0 }}>Timeline</h3>
              <div style={{ fontSize: 12, color: "#666" }}>Selected: {selectedYear ?? "NA"}</div>
            </div>

            <div style={{ fontSize: 12, color: "#666", marginBottom: 6 }}>Click a year (bar) to update histogram.</div>

            <T2Timeline
              data={timeline.data}
              selectedYear={selectedYear}
              onSelectYear={setSelectedYear}
              width={520}
              height={320}
            />
          </div>

          <div style={{ border: "1px solid #eee", borderRadius: 10, padding: 10 }}>
            <h3 style={{ margin: "0 0 6px 0" }}>Patent_Count Histogram</h3>
            <div style={{ fontSize: 12, color: "#666", marginBottom: 6 }}>
              Year: {selectedYear ?? "NA"} | N papers: {paperCountForSelectedYear}
            </div>

            <T2PatentHistogram year={selectedYear} values={patentListForSelectedYear} width={520} height={320} />
          </div>
        </div>
      )}
    </div>
  );
}