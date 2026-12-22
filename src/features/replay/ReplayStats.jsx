import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useDismissable } from "../../components/layerStack.js";
import { t, useT } from "../../i18n/index.js";
import { HEAT_COLS, HEAT_ROWS, createStatsCollector } from "./replayStats.js";
import { drawHeatmap, drawPitch, drawShots, pitchLayout, shotAtPoint } from "./statsDrawing.js";
import {
  bestValue, formatMinutes, formatRating, outcomeLabel, ratingClass, redShare, shotTime, sortPlayers,
  statCategories, statColumns, teamRows,
} from "./statsView.js";
import { formatReplayTime } from "./replayTimeline.js";
import "../../assets/css/replayStats.css";

const TEAM_CLASS = { 1: "red", 2: "blue" };
// Shown when the statistics failed (the engine gives null): nothing, in the usual shape.
const NO_STATS = createStatsCollector().summarize(null);

// Bar chart for the stats buttons: the icon font (fontello) has none.
// Sized and colored like a font icon (.svg-icon: 1em, current text color).
export function StatsIcon() {
  return (
    <svg className="svg-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 21h18v-2H3zM5 17h3V9H5zm5.5 0h3V4h-3zm5.5 0h3v-6h-3z" />
    </svg>
  );
}

// The team colors of the theme, for the canvases (they cannot read CSS variables).
function teamColors() {
  const style = getComputedStyle(document.documentElement);
  const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback;
  return { 1: read("--team-red", "#e56e56"), 2: read("--team-blue", "#5689e5") };
}

// A canvas with the field drawn as wide as its container; `paint(ctx, layout)` adds the rest.
function PitchCanvas({ field, paint, onPointerMove, onPointerLeave, children }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return undefined;
    const update = () => setWidth(Math.floor(wrap.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(wrap);
    return () => observer.disconnect();
  }, []);
  const layout = useMemo(() => (width > 0 ? pitchLayout(width, field) : null), [width, field]);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !layout) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(layout.width * dpr);
    canvas.height = Math.round(layout.height * dpr);
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawPitch(ctx, layout, field);
    paint?.(ctx, layout);
  }, [layout, field, paint]);
  const pointer = (handler) => handler && ((e) => {
    const rect = canvasRef.current.getBoundingClientRect();
    handler(e.clientX - rect.left, e.clientY - rect.top, layout);
  });
  return (
    <div className="pitch" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        style={{ width: layout?.width ?? "100%", height: layout?.height ?? 0 }}
        onPointerMove={pointer(onPointerMove)}
        onPointerLeave={onPointerLeave}
      />
      <span className="attack-arrow">{t("Attacking")} →</span>
      {children}
    </div>
  );
}

function Heatmap({ field, heat }) {
  const paint = useCallback((ctx, layout) => {
    if (heat) drawHeatmap(ctx, layout, heat, HEAT_COLS, HEAT_ROWS);
  }, [heat]);
  return <PitchCanvas field={field} paint={paint} />;
}

// start(shot): the first frame of the shot's match (its time is told from there).
function ShotMap({ field, shots, start }) {
  const [hovered, setHovered] = useState(null); // { shot, x, y } under the pointer
  const colors = useMemo(teamColors, []);
  const current = hovered && shots.includes(hovered.shot) ? hovered : null;
  const hoveredShot = current?.shot ?? null;
  const paint = useCallback((ctx, layout) => drawShots(ctx, layout, shots, colors, hoveredShot), [shots, colors, hoveredShot]);
  const move = useCallback((x, y, layout) => {
    const shot = layout ? shotAtPoint(layout, shots, x, y) : null;
    setHovered(shot ? { shot, x, y } : null);
  }, [shots]);
  return (
    <>
      <PitchCanvas field={field} paint={paint} onPointerMove={move} onPointerLeave={() => setHovered(null)}>
        {current && (
          <div className="shot-tooltip" style={{ left: current.x, top: current.y }}>
            <b className={TEAM_CLASS[current.shot.team]}>{current.shot.player}</b>
            <span>{outcomeLabel(current.shot.outcome)} · {shotTime(current.shot.frame, start(current.shot))}</span>
            <span>xG {current.shot.xG.toFixed(2)}{current.shot.onTarget ? ` · xGOT ${current.shot.xGOT.toFixed(2)}` : ""}</span>
            {current.shot.assistedBy && <span>{t("Pass from {name}", { name: current.shot.assistedBy })}</span>}
          </div>
        )}
      </PitchCanvas>
      <div className="shot-legend">
        <span><i className="dot goal" />{t("Goal")}</span>
        <span><i className="dot saved" />{t("Saved shot")}</span>
        <span><i className="dot blocked" />{t("Blocked")}</span>
        <span><i className="dot off" />{t("Off target")}</span>
        <span className="note">{t("Size: xG")}</span>
      </div>
    </>
  );
}

function shotTotals(shots) {
  const total = { shots: shots.length, onTarget: 0, goals: 0, xG: 0, xGOT: 0 };
  for (const shot of shots) {
    if (shot.onTarget) total.onTarget++;
    if (shot.outcome === "goal") total.goals++;
    total.xG += shot.xG;
    total.xGOT += shot.xGOT;
  }
  return total;
}

function RatingBadge({ rating, large = false }) {
  return <span className={`${ratingClass(rating)}${large ? " large" : ""}`}>{formatRating(rating)}</span>;
}

// team 0: a player of the whole replay who played matches in both teams.
function TeamName({ team }) {
  if (!team) return <span>{t("Both teams")}</span>;
  return <span className={TEAM_CLASS[team]}>{team === 1 ? t("Red") : t("Blue")}</span>;
}

function Summary({ stats, onPlayer }) {
  const red = stats.teams[1], blue = stats.teams[2];
  const top = stats.players.filter((p) => p.rating != null).slice(0, 3);
  return (
    <div className="stats-summary">
      <div className="team-compare">
        {teamRows().map((row) => {
          const share = redShare(row.value(red), row.value(blue));
          return (
            <div className="compare-row" key={row.label}>
              <span className="value red">{row.format(red)}</span>
              <span className="label">{row.label}</span>
              <span className="value blue">{row.format(blue)}</span>
              <div className="split"><div className="red" style={{ width: `${share * 100}%` }} /><div className="blue" /></div>
            </div>
          );
        })}
      </div>
      <div className="top-players">
        <h2>{t("Best players")}</h2>
        {top.length === 0 && <div className="empty">{t("Players need at least 30 seconds on the field to be rated.")}</div>}
        {top.map((p) => (
          <div key={p.key} className="top-player" onClick={() => onPlayer(p.key)}>
            <RatingBadge rating={p.rating} />
            <span className={`name ${TEAM_CLASS[p.team] ?? ""}`}>{p.name}</span>
            <span className="line">
              {t("{goals} G · {assists} A · {xg} xG", { goals: p.goals, assists: p.assists, xg: p.xG.toFixed(2) })}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PlayersTable({ stats, category, setCategory, sort, setSort, onPlayer }) {
  const columns = statColumns();
  const categories = statCategories();
  const current = categories.find((c) => c.id === category) ?? categories[0];
  const sortColumn = columns[sort.column] ?? columns.rating;
  const players = useMemo(() => sortPlayers(stats.players, sortColumn, sort.descending), [stats.players, sortColumn, sort.descending]);
  const best = Object.fromEntries(current.columns.map((id) => [id, bestValue(columns[id], stats.players)]));
  const sortBy = (id) => setSort((prev) => ({ column: id, descending: prev.column === id ? !prev.descending : !columns[id].lowerBetter }));
  return (
    <>
      <div className="stats-tabs small">
        {categories.map((c) => (
          <button key={c.id} className={c.id === current.id ? "active" : ""} onClick={() => setCategory(c.id)}>{c.label}</button>
        ))}
      </div>
      <div className="stats-table-wrap thin-scrollbar">
        <table className="stats-table">
          <thead>
            <tr>
              <th className="player">{t("Player")}</th>
              {current.columns.map((id) => (
                <th key={id} title={columns[id].title} className={sort.column === id ? "sorted" : ""} onClick={() => sortBy(id)}>
                  {columns[id].label}
                  {sort.column === id && <span className="sort-arrow">{sort.descending ? "▼" : "▲"}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {players.map((p) => (
              <tr key={p.key} onClick={() => onPlayer(p.key)} title={t("Show {name}'s statistics", { name: p.name })}>
                <td className={`player ${TEAM_CLASS[p.team] ?? ""}`}>{p.name}</td>
                {current.columns.map((id) => {
                  const column = columns[id];
                  const value = column.value(p);
                  return (
                    <td key={id} className={best[id] != null && value === best[id] ? "best" : ""}>
                      {id === "rating" ? <RatingBadge rating={p.rating} /> : column.format(p)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// playerKey: the player's key (replayStats.js playerKey: team and name).
function PlayerDetail({ stats, playerKey, onBack, scopeStart }) {
  const player = stats.players.find((p) => p.key === playerKey);
  const shots = useMemo(() => stats.shots.filter((s) => s.playerKey === playerKey), [stats.shots, playerKey]);
  if (!player) {
    return (
      <div className="player-detail">
        <button onClick={onBack}><i className="icon-left-dir" />{t("Back")}</button>
        <div className="empty">{t("{name} did not play here.", { name: playerKey.slice(playerKey.indexOf(":") + 1) })}</div>
      </div>
    );
  }
  const columns = statColumns();
  const categories = statCategories().filter((c) => c.id !== "general");
  return (
    <div className="player-detail">
      <div className="detail-header">
        <button onClick={onBack}><i className="icon-left-dir" />{t("Back")}</button>
        <RatingBadge rating={player.rating} large />
        <div className="who">
          <span className={`name ${TEAM_CLASS[player.team] ?? ""}`}>{player.name}</span>
          <span className="meta">
            <TeamName team={player.team} /> · {t("{time} played", { time: formatMinutes(player.minutes) })} · {t("{count} touches", { count: player.touches })}
            {player.possession != null && ` · ${t("{share} of the team's possession", { share: `${Math.round(player.possession * 100)}%` })}`}
          </span>
        </div>
      </div>
      <div className="detail-groups">
        {categories.map((c) => (
          <div className="detail-group" key={c.id}>
            <h2>{c.label}</h2>
            {c.columns.map((id) => (
              <div className="detail-row" key={id} title={columns[id].title}>
                <span>{columns[id].name ?? columns[id].label}</span>
                <b>{columns[id].format(player)}</b>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="detail-maps">
        <div>
          <h2>{t("Heatmap")}</h2>
          <Heatmap field={stats.field} heat={player.heat} />
        </div>
        <div>
          <h2>{t("Shot map")}</h2>
          <ShotMap field={stats.field} shots={shots} start={scopeStart} />
        </div>
      </div>
    </div>
  );
}

// Who the shot map and heatmap show: "all", "team:1", "team:2" or "player:<player key>".
function ViewPicker({ value, onChange, players, allowAll }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {allowAll && <option value="all">{t("All players")}</option>}
      <option value="team:1">{t("Red team")}</option>
      <option value="team:2">{t("Blue team")}</option>
      {[1, 2, 0].filter((team) => players.some((p) => p.team === team)).map((team) => (
        <optgroup key={team} label={team === 1 ? t("Red") : team === 2 ? t("Blue") : t("Both teams")}>
          {players.filter((p) => p.team === team).map((p) => (
            <option key={p.key} value={`player:${p.key}`}>{p.name}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function ShotsTab({ stats, view, setView, scopeStart }) {
  const shots = useMemo(() => {
    if (view.startsWith("team:")) return stats.shots.filter((s) => s.team === Number(view.slice(5)));
    if (view.startsWith("player:")) return stats.shots.filter((s) => s.playerKey === view.slice(7));
    return stats.shots;
  }, [stats.shots, view]);
  const totals = shotTotals(shots);
  return (
    <div className="map-tab">
      <div className="map-bar">
        <ViewPicker value={view} onChange={setView} players={stats.players} allowAll />
        <span className="totals">
          {t("{shots} shots · {onTarget} on target · {goals} goals · {xg} xG · {xgot} xGOT", {
            shots: totals.shots, onTarget: totals.onTarget, goals: totals.goals, xg: totals.xG.toFixed(2), xgot: totals.xGOT.toFixed(2),
          })}
        </span>
      </div>
      <ShotMap field={stats.field} shots={shots} start={scopeStart} />
      {shots.length > 0 && (
        <div className="shot-list thin-scrollbar">
          {shots.map((shot, i) => (
            <div key={i} className="shot-row">
              <span className="time">{shotTime(shot.frame, scopeStart(shot))}</span>
              <span className={`name ${TEAM_CLASS[shot.team]}`}>{shot.player}</span>
              <span className={`outcome ${shot.outcome}`}>{outcomeLabel(shot.outcome)}</span>
              <span>xG {shot.xG.toFixed(2)}</span>
              <span>{shot.onTarget ? `xGOT ${shot.xGOT.toFixed(2)}` : ""}</span>
              <span className="assist">{shot.assistedBy ? t("Pass from {name}", { name: shot.assistedBy }) : ""}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HeatTab({ stats, view, setView }) {
  const heat = useMemo(() => {
    if (view.startsWith("team:")) return stats.teams[Number(view.slice(5))]?.heat ?? null;
    return stats.players.find((p) => p.key === view.slice(7))?.heat ?? null;
  }, [stats, view]);
  return (
    <div className="map-tab">
      <div className="map-bar">
        <ViewPicker value={view} onChange={setView} players={stats.players} />
        <span className="totals">{t("Where the player (or team) spent the time while the ball was in play.")}</span>
      </div>
      <Heatmap field={stats.field} heat={heat} />
    </div>
  );
}

// Statistics of the replay: of the match `matchId` or of all of them (null), as the background
// analysis gets them (they fill in while it runs). engine: createReplayEngine; index: its index.
export default function ReplayStats({ engine, index, matchId = null, onClose }) {
  useT();
  useDismissable(onClose);
  const [scope, setScope] = useState(matchId);
  const [tab, setTab] = useState("summary");
  const [category, setCategory] = useState("general");
  const [sort, setSort] = useState({ column: "rating", descending: true });
  const [detail, setDetail] = useState(null); // the key of the player whose page is open
  const [shotView, setShotView] = useState("all");
  const [heatView, setHeatView] = useState("team:1");

  const matches = useMemo(() => index?.matches ?? [], [index]);
  // Cached by the engine until the analysis goes on: re-read on each render (index updates).
  const summary = engine.getStats(scope);
  const failed = summary == null;
  const stats = summary ?? NO_STATS;
  const percent = Math.floor((index?.progress ?? 0) * 100);
  const selected = scope == null ? null : matches.find((m) => m.id === scope) ?? null;
  // Shot times are told from the start of their match.
  const matchStart = useMemo(() => new Map(matches.map((m) => [m.id, m.start])), [matches]);
  const scopeStart = useCallback((shot) => matchStart.get(shot.matchId) ?? 0, [matchStart]);

  const showPlayer = (name) => {
    setDetail(name);
    setTab("players");
  };
  // Another match may not have the same players: the pickers start over.
  const changeScope = (id) => {
    setScope(id);
    setDetail(null);
    setShotView("all");
    setHeatView("team:1");
  };
  const selectTab = (id) => {
    setTab(id);
    if (id !== "players") setDetail(null);
  };

  const subtitle = selected
    ? [t("Match {n}", { n: selected.id }), selected.stadium, selected.end != null ? formatReplayTime(selected.end - selected.start) : null].filter(Boolean).join(" · ")
    : t("{count} matches · {time}", { count: stats.matchIds.length, time: formatReplayTime(stats.frames) });

  return (
    <div className="replay-stats-overlay" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog replay-stats-view">
        <div className="stats-header">
          <h1>{t("Statistics")}</h1>
          <select value={scope ?? "all"} onChange={(e) => changeScope(e.target.value === "all" ? null : Number(e.target.value))}>
            <option value="all">{t("Full replay")}</option>
            {matches.map((m) => (
              <option key={m.id} value={m.id}>
                {t("Match {n}", { n: m.id })} · {m.redScore}-{m.blueScore}{m.end == null ? " …" : ""}
              </option>
            ))}
          </select>
          <button data-hook="close" onClick={onClose}>{t("Close")}<span className="tooltip">[S]</span></button>
        </div>
        {index && !index.done ? (
          <div className="analysis">
            <span>{t("Analyzing replay... {percent}%", { percent })}</span>
            <div className="barbg"><div className="bar" style={{ width: `${percent}%` }} /></div>
          </div>
        ) : null}
        <div className="scoreline">
          <TeamName team={1} />
          <span className="score">{stats.score.red} - {stats.score.blue}</span>
          <TeamName team={2} />
          <span className="subtitle">{subtitle}</span>
        </div>
        <div className="stats-tabs">
          <button className={tab === "summary" ? "active" : ""} onClick={() => selectTab("summary")}>{t("Summary")}</button>
          <button className={tab === "players" ? "active" : ""} onClick={() => selectTab("players")}>{t("Players")}</button>
          <button className={tab === "shots" ? "active" : ""} onClick={() => selectTab("shots")}>{t("Shot map")}</button>
          <button className={tab === "heat" ? "active" : ""} onClick={() => selectTab("heat")}>{t("Heatmap")}</button>
        </div>
        <div className="stats-content thin-scrollbar">
          {failed ? (
            <div className="empty">{t("The statistics could not be computed for this replay.")}</div>
          ) : stats.players.length === 0 ? (
            <div className="empty">
              {index?.done ? t("No games were played in this replay.") : t("Analyzing replay... {percent}%", { percent })}
            </div>
          ) : tab === "summary" ? (
            <Summary stats={stats} onPlayer={showPlayer} />
          ) : tab === "players" ? (
            detail
              ? <PlayerDetail stats={stats} playerKey={detail} onBack={() => setDetail(null)} scopeStart={scopeStart} />
              : <PlayersTable stats={stats} category={category} setCategory={setCategory} sort={sort} setSort={setSort} onPlayer={showPlayer} />
          ) : tab === "shots" ? (
            <ShotsTab stats={stats} view={shotView} setView={setShotView} scopeStart={scopeStart} />
          ) : (
            <HeatTab stats={stats} view={heatView} setView={setHeatView} />
          )}
        </div>
      </div>
    </div>
  );
}
