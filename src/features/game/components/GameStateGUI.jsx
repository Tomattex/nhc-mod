import React, { useState, useEffect, useRef, useLayoutEffect, useMemo } from "react";
import { t, useT } from "../../../i18n/index.js";
import { usePlayerData } from "../../../hooks/usePlayerData.jsx";
import { hudBarPlacement, resolveHudLayout } from "../hudLayout.js";
import { useHudPreview } from "../hudPreview.js";
import "../../../assets/css/hud.css";

const noElementProps = () => undefined;
const classes = (...names) => names.filter(Boolean).join(" ");

// The top bar: scoreboard and timer, placed as the HUD layout says (hudLayout.js). Also drawn by
// HudLayoutEditor, which passes elementProps(id) to make them draggable.
// The timer's className must not change once mounted: GameStateGUI toggles "time-warn" and
// "blink" on it.
export function HudBar({ hud, red, blue, overtime, m1, m2, s1, s2, timerRef, elementProps = noElementProps }) {
  const barRef = useRef(null);
  const placement = useMemo(() => hudBarPlacement(hud), [hud]);
  // An element out of the bar is placed over the whole game area: stretch the bar's container to it.
  useLayoutEffect(() => {
    const container = barRef.current?.parentElement;
    if (!container || !placement.free) return;
    container.classList.add("hud-free");
    return () => container.classList.remove("hud-free");
  }, [placement.free]);
  const scoreboardProps = elementProps("scoreboard");
  const timerProps = elementProps("timer");
  return (
    <div ref={barRef} className="bar" data-hud-empty={placement.empty || undefined} data-hud-tall={placement.tall || undefined}>
      <div
        {...scoreboardProps}
        className={classes("scoreboard", scoreboardProps?.className)}
        style={placement.scoreboard.style}
        data-hud-free={placement.scoreboard.free || undefined}
      >
        <div className="teamicon red" />
        <div className="score">{red}</div>
        <div className="-">-</div>
        <div className="score">{blue}</div>
        <div className="teamicon blue" />
      </div>
      <div className="fps-limit-fix" />
      <div
        ref={timerRef}
        {...timerProps}
        className={classes("game-timer-view", timerProps?.className)}
        style={placement.timer.style}
        data-hud-free={placement.timer.free || undefined}
      >
        <span className={`overtime ${overtime ? 'on' : ''}`}>{t("OVERTIME!")}</span>
        <span className="digit" data-value={m1}>{m1}</span>
        <span className="digit" data-value={m2}>{m2}</span>
        <span className="null" data-value=":">:</span>
        <span className="digit" data-value={s1}>{s1}</span>
        <span className="digit" data-value={s2}>{s2}</span>
      </div>
    </div>
  );
}

// layout: a resolved HUD layout to use instead of the player's (and of the one being edited).
export default function GameStateGUI({ roomRef, layout }) {
  useT();
  const { player } = usePlayerData();
  const preview = useHudPreview();
  const savedLayout = useMemo(() => resolveHudLayout(player.hud, player.renderer), [player.hud, player.renderer]);
  const hud = layout ?? preview ?? savedLayout;
  const [roomScore, setRoomScore] = useState({ red: 0, blue: 0 });
  const [overtime, setOvertime] = useState(false);
  const [m1, setM1] = useState("0");
  const [m2, setM2] = useState("0");
  const [s1, setS1] = useState("0");
  const [s2, setS2] = useState("0");
  const timerView = useRef(null);

  useEffect(() => {
    // We poll gameState to avoid binding re-renders to the 60fps renderer
    let oldGUIValues = {};
    let interval = setInterval(() => {
      const room = roomRef.current;
      if (!room || !room.gameState) return;
      const gameState = room.gameState;
      
      const _redScore = gameState.redScore, _blueScore = gameState.blueScore;
      if (oldGUIValues.redScore !== _redScore || oldGUIValues.blueScore !== _blueScore) {
        setRoomScore({ red: _redScore, blue: _blueScore });
        oldGUIValues.redScore = _redScore;
        oldGUIValues.blueScore = _blueScore;
      }
      const totalGameTime = 60 * gameState.timeLimit;
      const elapsedGameTime = gameState.timeElapsed | 0;
      const s = elapsedGameTime % 60, m = (elapsedGameTime / 60) | 0;
      // Last 30 seconds: the timer blinks red. It is a class switched on and off by this poll, not
      // a CSS animation: an endless animation over the game canvas made the game stutter.
      if (elapsedGameTime < totalGameTime && elapsedGameTime > totalGameTime - 30) {
        if (!oldGUIValues.timeWarningActive) {
          timerView.current.classList.add("time-warn");
          oldGUIValues.timeWarningActive = true;
        }
        timerView.current.classList.toggle("blink");
      } else if (oldGUIValues.timeWarningActive) {
        timerView.current.classList.remove("time-warn", "blink");
        oldGUIValues.timeWarningActive = false;
      }
      if (totalGameTime !== 0 && elapsedGameTime > totalGameTime) {
        if (!oldGUIValues.overtimeActive) { setOvertime(true); oldGUIValues.overtimeActive = true; }
      } else if (oldGUIValues.overtimeActive) { setOvertime(false); oldGUIValues.overtimeActive = false; }

      const mm1 = ((m / 10) | 0) % 10, mm2 = m % 10, ss1 = ((s / 10) | 0) % 10, ss2 = s % 10;
      if (oldGUIValues.m1 !== mm1) { setM1("" + mm1); oldGUIValues.m1 = mm1; }
      if (oldGUIValues.m2 !== mm2) { setM2("" + mm2); oldGUIValues.m2 = mm2; }
      if (oldGUIValues.s1 !== ss1) { setS1("" + ss1); oldGUIValues.s1 = ss1; }
      if (oldGUIValues.s2 !== ss2) { setS2("" + ss2); oldGUIValues.s2 = ss2; }
    }, 500); // Check twice a second

    return () => {
      oldGUIValues = null;
      clearInterval(interval)
      interval = null
    };
  }, [roomRef]);

  return (
    <HudBar
      hud={hud}
      red={roomScore.red}
      blue={roomScore.blue}
      overtime={overtime}
      m1={m1}
      m2={m2}
      s1={s1}
      s2={s2}
      timerRef={timerView}
    />
  );
}
