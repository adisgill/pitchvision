// The live track record: every forecast logged in the append-only ledger before kickoff,
// graded on the last one made before the match, beside the closing line and the walk-forward
// replay. Outages in logging are shown, not hidden: a match during one is still graded on the
// last forecast logged before it, however old. The replay is a reconstruction (the base model
// refitted week by week on earlier results only) and is labelled as one; it never replaces a
// logged forecast. Spec 7.4.
import * as Plot from "@observablehq/plot";
import { useMemo } from "react";
import { Row } from "../../db";
import { css, fmt, LEAGUES } from "../../lib/format";
import { Figure } from "../../ui/Figure";
import { Card, ClubLink, DataTable, Legend, Tile } from "../../ui/kit";
import { rps as rpsOf } from "../accuracyLedger";

/** Days the daily job did not log, and why. Public on purpose. */
export const OUTAGES = [
  { from: "2026-11-17", to: "2026-11-21", cause: "The scheduled job stopped at the build step: Windows PowerShell treated the build's progress log as an error. Fixed Nov 22." },
  { from: "2026-11-24", to: "2026-12-28", cause: "FotMob changed its page markup, so the fixture list came back empty and the job logged zero forecasts a day without raising an error. Fixed Dec 28; the fetch now stops with an error if the league pages can't be read." },
];

const p3 = (r: Row, k: "p" | "replay" | "mkt"): [number, number, number] =>
  k === "p" ? [Number(r.p_home), Number(r.p_draw), Number(r.p_away)] : [Number(r[`${k}_h`]), Number(r[`${k}_d`]), Number(r[`${k}_a`])];

export function LiveRecord({ rows }: { rows: Row[] }) {
  const graded = useMemo(() => rows.filter((r) => r.finished && r.outcome != null && r.home_goals != null).map((r): Row => {
    const o = Number(r.outcome);
    const ahead = (new Date(r.kickoff_utc).getTime() - new Date(r.logged_at).getTime()) / 864e5;
    return { ...r, ahead, rps: rpsOf(p3(r, "p"), o),
             rps_replay: r.replay_h != null ? rpsOf(p3(r, "replay"), o) : null,
             rps_mkt: r.mkt_h != null ? rpsOf(p3(r, "mkt"), o) : null };
  }), [rows]);
  const both = graded.filter((r) => r.rps_mkt != null && r.rps_replay != null);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const se = (xs: number[]) => {
    const m = mean(xs);
    return xs.length > 1 && m != null ? Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1) / xs.length) : null;
  };
  const led = mean(both.map((r) => r.rps)), rep = mean(both.map((r) => r.rps_replay)), mk = mean(both.map((r) => r.rps_mkt));
  const gapLed = both.map((r) => r.rps - r.rps_mkt), gapRep = both.map((r) => r.rps_replay - r.rps_mkt);
  const fresh = graded.filter((r) => r.ahead <= 3), stale = graded.filter((r) => r.ahead > 3);
  const first = rows.length ? rows.map((r) => String(r.logged_at)).sort()[0] : null;
  const days = [...new Set(rows.map((r) => String(r.logged_at).slice(0, 10)))].sort();

  const weekly = useMemo(() => {
    const m = new Map<string, Row[]>();
    both.forEach((r) => {
      const d = new Date(r.kickoff_utc);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      const k = d.toISOString().slice(0, 10);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(r);
    });
    return [...m.entries()].sort().flatMap(([wk, rs]) => [
      { wk: new Date(wk), series: "Logged forecast", v: mean(rs.map((r) => r.rps))!, n: rs.length },
      { wk: new Date(wk), series: "Walk-forward replay", v: mean(rs.map((r) => r.rps_replay))!, n: rs.length },
      { wk: new Date(wk), series: "Closing line", v: mean(rs.map((r) => r.rps_mkt))!, n: rs.length },
    ]);
  }, [both]);
  const plot = useMemo(() => {
    if (!weekly.length) return undefined;
    const outs = OUTAGES.map((o) => ({ x1: new Date(o.from), x2: new Date(new Date(o.to).getTime() + 864e5) }));
    return (width: number) => ({
      width, height: 280,
      x: { label: null, type: "time" as const },
      y: { label: "Average RPS by week (lower is better)", grid: true, zero: false },
      color: { domain: ["Logged forecast", "Walk-forward replay", "Closing line"], range: [css("--s1"), css("--s3"), css("--muted")] },
      marks: [
        Plot.rectX(outs, { x1: "x1", x2: "x2", fill: css("--neg"), fillOpacity: 0.08 }),
        Plot.line(weekly, { x: "wk", y: "v", stroke: "series", strokeWidth: 2 }),
        Plot.dot(weekly, { x: "wk", y: "v", fill: "series", r: 3.5, stroke: css("--surface"), strokeWidth: 1.5 }),
        Plot.tip(weekly, Plot.pointer({ x: "wk", y: "v", z: "series", title: (d: any) => `Week of ${fmt.dayYear(d.wk)}\n${d.series}: ${d.v.toFixed(4)} over ${d.n} matches` })),
      ],
    });
  }, [weekly]);
  const recent = [...graded].sort((a, b) => String(b.kickoff_utc).localeCompare(String(a.kickoff_utc))).slice(0, 40);

  return (
    <div className="grid">
      <div className="c12">
        <div className="tiles">
          <Tile label="Fixtures with a logged forecast" value={fmt.n(rows.length)} delta={first ? `logging since ${first.slice(0, 10)} · ${days.length} logging days` : ""} />
          <Tile label="Graded" value={fmt.n(graded.length)} delta={`${fmt.n(fresh.length)} logged within 3 days of kickoff, ${fmt.n(stale.length)} earlier`} />
          <Tile label="Logged forecasts v closing line" value={led != null && mk != null ? `${led.toFixed(4)} v ${mk.toFixed(4)}` : "–"}
                delta={gapLed.length ? `gap ${fmt.signed(mean(gapLed), 4)} ± ${fmt.n(1.96 * (se(gapLed) ?? 0), 4)} RPS on ${fmt.n(both.length)} matches` : "no closing odds yet"} />
          <Tile label="Walk-forward replay v closing line" value={rep != null && mk != null ? `${rep.toFixed(4)} v ${mk.toFixed(4)}` : "–"}
                delta={gapRep.length ? `gap ${fmt.signed(mean(gapRep), 4)} ± ${fmt.n(1.96 * (se(gapRep) ?? 0), 4)} · reconstruction` : ""} />
        </div>
      </div>
      <div className="c12">
        <div className="verdict">
          <b>Logging gaps.</b> The ledger is only as good as the job that writes it, so the gaps are listed here rather than smoothed over.
          {OUTAGES.map((o) => <div key={o.from} style={{ marginTop: 6 }}><strong>{fmt.dayYear(o.from)} – {fmt.dayYear(o.to)}.</strong> {o.cause}</div>)}
          <div style={{ marginTop: 6 }}>Nothing was backfilled. Each day's log covers every remaining fixture of the season, so matches in a gap are graded on the last forecast logged before them, made further ahead than usual. The walk-forward replay shows what the model would have said with each week's results; it is a reconstruction and is never graded as a logged forecast.</div>
        </div>
      </div>
      <div className="c12">
        {plot && <Figure title="The live record, week by week" subtitle="Average RPS of the logged forecasts, the walk-forward replay and the closing line on the same matches. Shaded weeks fall in a logging gap."
          source="pitchvision ledger, football-data.co.uk closing odds" plot={plot} alt="Weekly RPS of logged forecasts, replay and closing line"
          table={{ rows: weekly, cols: [["wk", "Week", (v) => fmt.date(v)], ["series", "Series"], ["v", "RPS", (v) => v.toFixed(4)], ["n", "Matches"]] }}>
          <Legend items={[{ label: "Logged forecast", color: "var(--s1)", kind: "line" }, { label: "Walk-forward replay (reconstruction)", color: "var(--s3)", kind: "line" }, { label: "Closing line", color: "var(--muted)", kind: "line" }]} />
        </Figure>}
      </div>
      <div className="c12">
        <Card title="An append-only public ledger" sub="Every day, before kickoff, the forecast for each remaining fixture is appended to a ledger that is never edited. Each match is graded on the last forecast made before it kicked off: no backfilling, no quiet revisions.">
          {recent.length ? (
            <DataTable rows={recent} maxHeight={460} cols={[
              { key: "kickoff_utc", label: "Kickoff", fmt: (v) => String(v).slice(0, 10) },
              { key: "competition_id", label: "League", fmt: (v) => LEAGUES[v] ?? v },
              { key: "home_name", label: "Home", fmt: (v, r) => <ClubLink id={r.home_club} name={v} /> },
              { key: "home_goals", label: "Score", center: true, fmt: (v, r) => `${v}–${r.away_goals}` },
              { key: "away_name", label: "Away", fmt: (v, r) => <ClubLink id={r.away_club} name={v} /> },
              { key: "p_home", label: "Logged H / D / A", num: true, fmt: (v, r) => `${fmt.pct(Number(v))} / ${fmt.pct(Number(r.p_draw))} / ${fmt.pct(Number(r.p_away))}` },
              { key: "ahead", label: "Logged", num: true, fmt: (v) => `${Math.round(v)}d before` },
              { key: "rps", label: "RPS", num: true, fmt: (v) => v.toFixed(3) },
              { key: "rps_replay", label: "Replay", num: true, fmt: (v) => (v == null ? "–" : v.toFixed(3)) },
              { key: "rps_mkt", label: "Closing", num: true, fmt: (v) => (v == null ? "–" : v.toFixed(3)) },
            ]} />
          ) : <p className="small muted">No logged fixture has been played yet.</p>}
        </Card>
      </div>
    </div>
  );
}
