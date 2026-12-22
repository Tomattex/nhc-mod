import React, { useRef, useEffect, useSyncExternalStore } from "react";
import PlayerListView from './PlayerListView.jsx';
import { t, useT } from "../../../i18n/index.js";
import { playerCountText } from "../playerChat.js";

const noMutes = () => null;
const subscribeNothing = () => () => {};

export default React.memo(function RoomHeader({
  roomRef,
  roomName,
  stadiumName,
  isAdmin,
  teamsLocked,
  gameStarted,
  timeLimit,
  scoreLimit,
  setTimeLimit,
  setScoreLimit,
  handleRec,
  isRecording,
  handleLink,
  handleLeave,
  handleStadiumPick,
  handleKits,
  players,
  setPopup,
  // Optional (the replay player has none of them): the room's player limit (null when unknown),
  // and its chat session and the chat mention for the player menu.
  maxPlayers = null,
  session = null,
  onMention = null,
}) {
  useT();
  const mutes = useSyncExternalStore(session?.mutes?.subscribe ?? subscribeNothing, session?.mutes?.getSnapshot ?? noMutes);
  const menuProps = { session, mutes, onMention };
  const playerRef = useRef(null);

  useEffect(() => {
      playerRef.current = players;
    }, [players]);

  const safeRoom = roomRef?.current;

  return (
    <div className="room-view" style={{ display: 'flex' }}>
      <div className="container">
        <h1 data-hook="room-name">
          {roomName}
          <span className="room-player-count" data-hook="player-count" title={maxPlayers ? t("Players in the room / player limit") : t("Players in the room")}>
            {playerCountText(players.length, maxPlayers)}
          </span>
        </h1>
        <div className="header-btns">
          <button data-hook="rec-btn" onClick={handleRec} className={isRecording ? 'active' : ''}><i className="icon-circle"></i>{t("Rec")}</button>
          <button data-hook="link-btn" onClick={handleLink}><i className="icon-link"></i>{t("Link")}</button>
          <button data-hook="leave-btn" onClick={handleLeave}><i className="icon-logout"></i>{t("Leave")}</button>
        </div>
        <div className="teams">
          <div className="tools">
            <button data-hook="auto-btn" hidden={!isAdmin} onClick={() => safeRoom?.autoTeams()}>{t("Auto")}</button>
            <button data-hook="rand-btn" hidden={!isAdmin} onClick={() => safeRoom?.randTeams()}>{t("Rand")}</button>
            <button data-hook="lock-btn" hidden={!isAdmin} onClick={() => safeRoom?.lockTeams()}><i className={`icon-lock${teamsLocked ? '' : '-open'}`}></i>{t("Lock")}</button>
            <button data-hook="reset-all-btn" hidden={!isAdmin} disabled="" onClick={() => safeRoom?.resetTeams()}>{t("Reset")}</button>
            <button data-hook="kits-btn" hidden={!handleKits} onClick={handleKits}>{t("Kits")}</button>
          </div>
          <PlayerListView
            players={players}
            teamId={1}
            teamClass={"t-red"}
            joinLabel={t("Red")}
            showReset
            gameStarted={gameStarted}
            teamsLocked={teamsLocked}
            isAdmin={isAdmin}
            room={safeRoom}
            showPopup={setPopup}
            {...menuProps}
          />
          <PlayerListView
            players={players}
            teamId={0}
            teamClass={"t-spec"}
            joinLabel={t("Spectators")}
            showReset={false}
            gameStarted={gameStarted}
            teamsLocked={teamsLocked}
            isAdmin={isAdmin}
            room={safeRoom}
            showPopup={setPopup}
            {...menuProps}
          />
          <PlayerListView
            players={players}
            teamId={2}
            teamClass={"t-blue"}
            joinLabel={t("Blue")}
            showReset
            gameStarted={gameStarted}
            teamsLocked={teamsLocked}
            isAdmin={isAdmin}
            room={safeRoom}
            showPopup={setPopup}
            {...menuProps}
          />
          <div className="spacer "></div>
        </div>
        <div className="settings">
          <div>
            <label className="lbl">{t("Time limit")}</label>
            <select onChange={(e) => setTimeLimit(Number(e.target.value))} value={timeLimit} data-hook="time-limit-sel" disabled={!isAdmin || !!safeRoom?.gameState}>
              {[...Array(15).keys()].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="lbl">{t("Score limit")}</label>
            <select onChange={(e) => setScoreLimit(Number(e.target.value))} value={scoreLimit} data-hook="score-limit-sel" disabled={!isAdmin || !!safeRoom?.gameState}>
              {[...Array(15).keys()].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="lbl">{t("Stadium")}</label>
            <label className={`val ${safeRoom?.stadium?.isCustom ? 'custom' : ''}`} data-hook="stadium-name">{stadiumName}</label>
            <button className="" data-hook="stadium-pick" hidden={!isAdmin} disabled={!!safeRoom?.gameState} onClick={handleStadiumPick}>{t("Pick")}</button>
          </div>
        </div>
        <div className="controls">
          <button data-hook="start-btn" hidden={!isAdmin || !!safeRoom?.gameState} onClick={() => safeRoom?.startGame()}><i className="icon-play" ></i>{t("Start game")}</button>
          <button data-hook="stop-btn" hidden={!isAdmin || !safeRoom?.gameState} onClick={() => safeRoom?.stopGame()}><i className="icon-stop"></i>{t("Stop game")}</button>
          <button data-hook="pause-btn" hidden={!isAdmin} onClick={() => safeRoom?.pauseGame()}><i className="icon-pause"></i>{t("Pause")} (P)</button>
        </div>
      </div>
    </div>
  );
})
