import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDismissable } from "../../../components/layerStack.js";
import ConfirmDialog from "../../../components/ConfirmDialog.jsx";
import Toggle from "../../../components/Toggle.jsx";
import SliderOption from "../../../components/SliderOption.jsx";
import SelectOption from "../../../components/SelectOption.jsx";
import { t, useT } from "../../../i18n/index.js";
import { isNW } from "../../../platform/index.js";
import { isHudHidden } from "../../plugins/clientPlugins.js";
import { HudBar } from "./GameStateGUI.jsx";
import { useAreaSize } from "./useAreaSize.js";
import { setHudPreview } from "../hudPreview.js";
import {
  ANCHORS,
  BAR_ELEMENTS,
  HUD_ELEMENTS,
  NET_GRAPH_SIZE,
  TEXT_ELEMENTS,
  TEXT_FONT_SIZE,
  anchorFractions,
  defaultHudElement,
  hasQualityColor,
  hudAnchorPoint,
  hudViewSize,
  isBarElement,
  placeHudBox,
  resetHudElement,
  resetHudLayout,
  resolveHudLayout,
  sameHudElement,
  snapHudBox,
} from "../hudLayout.js";
import "../../../assets/css/hud.css";

const SNAP_PX = 6;
// The renderer's texts as they look with a good connection.
const SAMPLE_TEXT = { fps: "FPS: 60", inputLag: "Input Lag: 0.00ms", netGraph: "Ping: 35ms  (max 48)", packetLoss: "Packet Loss: 0%" };
const QUALITY_SAMPLE_COLOR = { netGraph: "#33ff33", packetLoss: "#8ed2ab" };
const SAMPLE_PINGS = [32, 35, 31, 38, 44, 36, 33, 30, 41, 52, 47, 39, 35, 34, 36, 70, 58, 42, 37, 33, 31, 35, 38, 36, 34, 40, 45, 39, 35, 33];
const FLEX_ALIGN = { 0: "flex-start", 0.5: "center", 1: "flex-end" };

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const classes = (...names) => names.filter(Boolean).join(" ");

function elementLabel(id) {
  switch (id) {
    case "scoreboard": return t("Scoreboard");
    case "timer": return t("Timer");
    case "fps": return t("FPS counter");
    case "inputLag": return t("Input lag");
    case "netGraph": return t("Network graph");
    case "packetLoss": return t("Packet loss");
    default: return id;
  }
}

function anchorLabel(anchor) {
  switch (anchor) {
    case "top-left": return t("Top left");
    case "top": return t("Top");
    case "top-right": return t("Top right");
    case "left": return t("Left");
    case "center": return t("Center");
    case "right": return t("Right");
    case "bottom-left": return t("Bottom left");
    case "bottom": return t("Bottom");
    case "bottom-right": return t("Bottom right");
    default: return anchor;
  }
}

// The ping text with the bars under it, as the renderer draws the network graph.
function NetGraphSample({ scale }) {
  const { width, height, textHeight } = NET_GRAPH_SIZE;
  const barWidth = width / SAMPLE_PINGS.length;
  return (
    <>
      <span style={{ height: textHeight * scale, lineHeight: `${textHeight * scale}px` }}>{SAMPLE_TEXT.netGraph}</span>
      <svg className="hud-net-bars" width={width * scale} height={height * scale} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        {SAMPLE_PINGS.map((ms, i) => {
          const barHeight = Math.max(1, (Math.min(ms, 250) / 250) * height);
          return <rect key={i} x={i * barWidth} y={height - barHeight} width={barWidth} height={barHeight} fill={ms < 60 ? "#33ff33" : "#ffff33"} />;
        })}
      </svg>
    </>
  );
}

// Full-screen editor for the in-game HUD: drag the elements to move them (they snap to the edges,
// the center and each other), and set each one's visibility, size, opacity and color in the panel.
// Over a live game (room with a game running) the game shows the changes as they are made.
// hud: player.hud; renderer: player.renderer (show* toggles, resolution); room: the room, if any.
// onSave(layout) gets the resolved layout (see hudLayout.js savedHudLayout / hudToggles).
export default function HudLayoutEditor({ hud, renderer, room, onSave, onClose }) {
  useT();
  const [areaRef, area] = useAreaSize();
  const [initialLayout] = useState(() => resolveHudLayout(hud, renderer));
  const [layout, setLayout] = useState(initialLayout);
  const [selected, setSelected] = useState("scoreboard");
  const [guides, setGuides] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [panelOffset, setPanelOffset] = useState({ x: 0, y: 0 });
  const [revision, setRevision] = useState(0); // remounts the sliders after a reset
  const boxesRef = useRef({});
  const dragRef = useRef(null);
  const panelDragRef = useRef(null);

  const live = !!room?.renderer && !!room?.gameState;
  const isHost = !!room?.isHost;
  const textsHidden = live && isHudHidden();
  // The renderer lays its texts out in its own resolution, stretched to the screen.
  const view = hudViewSize(renderer, area.width, area.height, isNW);
  const unit = { x: area.width / view.width, y: area.height / view.height };
  const dirty = useMemo(
    () => HUD_ELEMENTS.some((id) => !sameHudElement(layout[id], initialLayout[id])),
    [layout, initialLayout],
  );

  // The game shows the layout being edited until the editor closes.
  useEffect(() => {
    setHudPreview(layout);
  }, [layout]);
  useEffect(() => () => setHudPreview(null), []);

  // The settings window it is opened from (and the room view over a live game) would cover it.
  useEffect(() => {
    document.body.classList.add("hud-editing");
    document.body.classList.toggle("hud-editing-live", live);
    return () => document.body.classList.remove("hud-editing", "hud-editing-live");
  }, [live]);

  useDismissable(() => (dirty ? setConfirming(true) : onClose()));

  const save = () => {
    onSave(layout);
    onClose();
  };

  const update = (id, patch) => setLayout((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));

  // An element's box on the editor area (px), as drawn now; null while it is not drawn.
  const boxOf = (id) => {
    const el = boxesRef.current[id], areaEl = areaRef.current;
    if (!el || !areaEl) return null;
    const rect = el.getBoundingClientRect(), areaRect = areaEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;
    return { left: rect.left - areaRect.left, top: rect.top - areaRect.top, width: rect.width, height: rect.height };
  };

  // Out of the bar, the scoreboard or timer gets the bar's padding around it: keep that in place.
  const outOfBarBox = (id, box) => {
    const padding = 5 * layout[id].scale;
    return { left: box.left - padding, top: box.top - padding, width: box.width + 2 * padding, height: box.height + 2 * padding };
  };
  const dragBox = (id) => {
    const box = boxOf(id);
    return box && isBarElement(id) && layout[id].inBar ? outOfBarBox(id, box) : box;
  };

  // The element placed to cover box (editor px), with that anchor or the one for where it is.
  const placed = (id, item, box, anchor) => {
    if (isBarElement(id)) return placeHudBox(item, box, area.width, area.height, anchor);
    const logical = { left: box.left / unit.x, top: box.top / unit.y, width: box.width / unit.x, height: box.height / unit.y };
    return placeHudBox(item, logical, view.width, view.height, anchor);
  };

  // Moves the element's box to box: snapped to the edges, the center and the other elements
  // (others: their boxes; null to not snap), and kept inside the area.
  const moveTo = (id, box, others) => {
    let { left, top } = box, guideX = null, guideY = null;
    if (others) ({ left, top, guideX, guideY } = snapHudBox(box, area.width, area.height, others, SNAP_PX));
    left = clamp(left, 0, Math.max(0, area.width - box.width));
    top = clamp(top, 0, Math.max(0, area.height - box.height));
    setGuides(others ? { x: guideX, y: guideY } : null);
    setLayout((prev) => ({ ...prev, [id]: placed(id, prev[id], { ...box, left, top }) }));
  };

  const startDrag = (id, e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelected(id);
    e.currentTarget.focus({ preventScroll: true });
    const box = dragBox(id);
    if (!box) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const others = HUD_ELEMENTS.filter((other) => other !== id).map(boxOf).filter(Boolean);
    dragRef.current = { id, pointerId: e.pointerId, x: e.clientX, y: e.clientY, box, others, moved: false };
  };

  const moveDrag = (e) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return; // a tap only selects
    drag.moved = true;
    moveTo(drag.id, { ...drag.box, left: drag.box.left + dx, top: drag.box.top + dy }, drag.others);
  };

  const endDrag = (e) => {
    if (dragRef.current?.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setGuides(null);
  };

  // Arrow keys move the focused element 1 px (10 with Shift), without snapping.
  const nudge = (id, e) => {
    const step = e.shiftKey ? 10 : 1;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!delta) return;
    e.preventDefault();
    const box = dragBox(id);
    if (box) moveTo(id, { ...box, left: box.left + delta[0], top: box.top + delta[1] }, null);
  };

  // Over a live game the real element shows under its box: the box only outlines it.
  const isGhost = (id) => {
    if (!live || !layout[id].visible) return false;
    if (isBarElement(id)) return true;
    return !textsHidden && !(isHost && hasQualityColor(id));
  };

  const editableProps = (id) => {
    const item = layout[id];
    return {
      ref: (el) => {
        boxesRef.current[id] = el;
      },
      tabIndex: 0,
      "data-label": elementLabel(id),
      className: classes(
        "hud-editable",
        selected === id && "selected",
        !item.visible && "hud-hidden",
        isGhost(id) && "ghost",
        (item.inBar || anchorFractions(item.anchor).ay === 0) && "label-below",
      ),
      onPointerDown: (e) => startDrag(id, e),
      onPointerMove: moveDrag,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onKeyDown: (e) => nudge(id, e),
    };
  };

  // Hidden elements out of the bar still show (faded) here, so they can be placed.
  const barLayout = useMemo(() => {
    const result = { ...layout };
    for (const id of BAR_ELEMENTS) {
      if (!layout[id].visible && !layout[id].inBar) result[id] = { ...layout[id], visible: true };
    }
    return result;
  }, [layout]);

  // A new anchor that keeps the element where it is.
  const reanchor = (id, anchor) => {
    const box = boxOf(id);
    setLayout((prev) => ({ ...prev, [id]: box ? placed(id, prev[id], box, anchor) : { ...prev[id], anchor } }));
  };

  const setInBar = (id, inBar) => {
    if (inBar) return update(id, { inBar: true });
    const box = dragBox(id);
    setLayout((prev) => ({ ...prev, [id]: box ? placed(id, prev[id], box) : { ...prev[id], inBar: false } }));
  };

  const resetSelected = () => {
    setLayout((prev) => ({ ...prev, [selected]: resetHudElement(selected, prev[selected]) }));
    setRevision((n) => n + 1);
  };

  const resetAll = () => {
    setLayout((prev) => resetHudLayout(prev));
    setRevision((n) => n + 1);
  };

  const endPanelDrag = (e) => {
    if (panelDragRef.current?.pointerId === e.pointerId) panelDragRef.current = null;
  };
  const panelDragHandlers = {
    onPointerDown: (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
      panelDragRef.current = { pointerId: e.pointerId, x: e.clientX - panelOffset.x, y: e.clientY - panelOffset.y };
    },
    onPointerMove: (e) => {
      const drag = panelDragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      setPanelOffset({
        x: clamp(e.clientX - drag.x, -area.width / 2, area.width / 2),
        y: clamp(e.clientY - drag.y, -area.height / 2, area.height / 2),
      });
    },
    onPointerUp: endPanelDrag,
    onPointerCancel: endPanelDrag,
  };

  const item = layout[selected];
  const defaults = defaultHudElement(selected);
  const isBar = isBarElement(selected);

  return createPortal(
    // Clicks and keys here must not reach the game (a mouse button can be bound to kick, Tab
    // opens the chat...). Escape still closes the editor: the layer stack sees it first.
    <div
      className={classes("hud-editor", live && "live")}
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div ref={areaRef} className="game-state-view hud-edit-area">
        <div className="bar-container">
          <HudBar hud={barLayout} red={0} blue={0} overtime={false} m1="0" m2="0" s1="0" s2="0" elementProps={editableProps} />
        </div>
        {TEXT_ELEMENTS.map((id) => {
          const text = layout[id];
          const point = hudAnchorPoint(text, view.width, view.height);
          const props = editableProps(id);
          return (
            <div
              key={id}
              {...props}
              className={classes("hud-edit-text", props.className)}
              style={{
                left: point.x * unit.x,
                top: point.y * unit.y,
                transform: `translate(${-point.ax * 100}%, ${-point.ay * 100}%) scale(${unit.x}, ${unit.y})`,
                transformOrigin: `${point.ax * 100}% ${point.ay * 100}%`,
              }}
            >
              <div
                className="hud-edit-content"
                style={{
                  fontSize: TEXT_FONT_SIZE[id] * text.scale,
                  color: text.color ?? QUALITY_SAMPLE_COLOR[id],
                  opacity: text.opacity * (text.visible ? 1 : 0.35),
                  alignItems: FLEX_ALIGN[point.ax],
                }}
              >
                {id === "netGraph" ? <NetGraphSample scale={text.scale} /> : SAMPLE_TEXT[id]}
              </div>
            </div>
          );
        })}
        {guides?.x != null && <div className="hud-guide x" style={{ left: guides.x }} />}
        {guides?.y != null && <div className="hud-guide y" style={{ top: guides.y }} />}
      </div>

      <div
        className="dialog settings-view hud-editor-panel"
        style={{ transform: `translate(calc(-50% + ${panelOffset.x}px), calc(-50% + ${panelOffset.y}px))` }}
      >
        <h1 {...panelDragHandlers}>{t("Edit HUD")}</h1>
        <div className="section selected">
          <p className="hud-editor-hint">
            {t("Drag the elements to move them: they snap to the edges, the center and each other. The arrow keys move the selected one.")}
          </p>
          <div className="option-row">
            <div style={{ flex: 1 }}>{t("Element")}</div>
            <select value={selected} onChange={(e) => setSelected(e.target.value)}>
              {HUD_ELEMENTS.map((id) => (
                <option key={id} value={id}>
                  {layout[id].visible ? elementLabel(id) : t("{name} (hidden)", { name: elementLabel(id) })}
                </option>
              ))}
            </select>
          </div>
          <Toggle
            title={t("Visible")}
            value={item.visible}
            defaultValue={defaults.visible}
            onChange={(value) => update(selected, { visible: value })}
          />
          {isBar && (
            <Toggle
              title={t("In the top bar")}
              value={item.inBar}
              defaultValue={defaults.inBar}
              onChange={(value) => setInBar(selected, value)}
            />
          )}
          {!item.inBar && (
            <SelectOption
              title={t("Anchor")}
              value={item.anchor}
              options={ANCHORS.map((anchor) => ({ value: anchor, label: anchorLabel(anchor) }))}
              defaultValue={defaults.anchor}
              onChange={(anchor) => reanchor(selected, anchor)}
            />
          )}
          <SliderOption
            key={`size-${selected}-${revision}`}
            title={t("Size (%)")}
            min={50}
            max={300}
            step={5}
            value={Math.round(item.scale * 100)}
            defaultValue={100}
            onChange={(value) => update(selected, { scale: value / 100 })}
          />
          <SliderOption
            key={`opacity-${selected}-${revision}`}
            title={t("Opacity (%)")}
            min={10}
            max={100}
            step={5}
            value={Math.round(item.opacity * 100)}
            defaultValue={100}
            onChange={(value) => update(selected, { opacity: value / 100 })}
          />
          {hasQualityColor(selected) && (
            <Toggle
              title={t("Color by connection quality")}
              value={item.color === null}
              defaultValue={true}
              onChange={(value) => update(selected, { color: value ? null : QUALITY_SAMPLE_COLOR[selected] })}
            />
          )}
          {!isBar && item.color !== null && (
            <div className="option-row">
              <div style={{ flex: 1 }}>{t("Color")}</div>
              <input type="color" value={item.color} onChange={(e) => update(selected, { color: e.target.value })} />
              {!hasQualityColor(selected) && item.color !== defaults.color && (
                <a className="hud-reset-link" onClick={() => update(selected, { color: defaults.color })}>{t("Reset")}</a>
              )}
            </div>
          )}
          {isHost && hasQualityColor(selected) && (
            <p className="hud-editor-note">{t("The network graph and packet loss are not shown in rooms you host.")}</p>
          )}
          <div className="hud-editor-buttons">
            <button type="button" onClick={resetSelected} disabled={sameHudElement(item, resetHudElement(selected, item))}>
              {t("Reset element")}
            </button>
            <button type="button" onClick={resetAll}>{t("Reset all")}</button>
          </div>
        </div>
        <div className="hud-editor-actions">
          {dirty && <span className="theme-editor-unsaved">{t("Unsaved changes")}</span>}
          <button type="button" onClick={onClose}>{t("Cancel")}</button>
          <button type="button" className="confirm-primary" onClick={save}>{t("Save")}</button>
        </div>
      </div>

      {confirming && (
        <ConfirmDialog
          title={t("Unsaved changes")}
          message={t("Your HUD has changes that were not saved. Save them?")}
          onDismiss={() => setConfirming(false)}
          buttons={[
            { label: t("Save"), onClick: save, className: "confirm-primary" },
            { label: t("Discard"), onClick: onClose, className: "confirm-danger" },
            { label: t("Cancel"), onClick: () => setConfirming(false) },
          ]}
        />
      )}
    </div>,
    document.body,
  );
}
