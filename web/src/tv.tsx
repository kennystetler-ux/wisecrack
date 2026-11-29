// The TV screen: creates the room, shows how to join, then runs the show.
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import QRCode from "qrcode";
import "./common/style.css";
import { useRoom } from "./common/net";
import { sfx, unlockAudio } from "./common/sound";
import { Logo, Sticker } from "./common/ui";
import { actingHost, audience, contestants } from "../../shared/engine";
import { isRoomCode } from "../../shared/protocol";
import { MIN_PLAYERS, type GameView } from "../../shared/types";

const TV_ROOM = "wisecrack:tvRoom";

function TvApp() {
  const [code, setCode] = useState<string | null>(() => {
    const fromUrl = new URLSearchParams(location.search).get("room")?.toUpperCase();
    if (fromUrl && isRoomCode(fromUrl)) return fromUrl;
    const saved = sessionStorage.getItem(TV_ROOM);
    return saved && isRoomCode(saved) ? saved : null;
  });
  const [err, setErr] = useState<string | null>(null);
  const [audioOn, setAudioOn] = useState(false);

  useEffect(() => {
    if (code) {
      sessionStorage.setItem(TV_ROOM, code);
      history.replaceState(null, "", `/tv?room=${code}`);
      return;
    }
    let gone = false;
    fetch("/api/rooms", { method: "POST" })
      .then((r) => r.json() as Promise<{ code?: string; error?: string }>)
      .then((d: { code?: string; error?: string }) => {
        if (gone) return;
        if (d.code) setCode(d.code);
        else setErr(d.error ?? "Couldn't make a room.");
      })
      .catch(() => !gone && setErr("Can't reach the game server."));
    return () => { gone = true; };
  }, [code]);

  const newRoom = () => {
    sessionStorage.removeItem(TV_ROOM);
    history.replaceState(null, "", "/tv");
    setErr(null);
    setCode(null);
  };

  return (
    <div className="tv" onClick={audioOn ? undefined : () => { unlockAudio(); setAudioOn(true); }}>
      <div className="tv-frame">
        {code ? <Stage code={code} audioOn={audioOn} onNewRoom={newRoom} /> : (
          <div className="tv-message">
            <Logo size="calc(var(--u) * 8)" />
            <div className="status-pill">{err ?? "Setting up a room..."}</div>
            {err && <button className="btn" style={{ width: "auto" }} onClick={newRoom}>TRY AGAIN</button>}
          </div>
        )}
      </div>
      {code && !audioOn && <div className="tv-note">Click anywhere to turn on sound</div>}
    </div>
  );
}

function Stage({ code, audioOn, onNewRoom }: { code: string; audioOn: boolean; onNewRoom: () => void }) {
  const room = useRoom(code, { role: "tv" });
  const s = room.state;
  useCues(s, audioOn);

  if (room.status === "gone") {
    return (
      <div className="tv-message">
        <Logo size="calc(var(--u) * 8)" />
        <div className="status-pill">{room.fatal ?? "That room has closed."}</div>
        <button className="btn" style={{ width: "auto", fontSize: "calc(var(--u) * 2.4)" }} onClick={onNewRoom}>NEW GAME</button>
      </div>
    );
  }
  if (!s) return <div className="tv-message"><div className="status-pill">Connecting...</div></div>;
  return (
    <>
      {s.phase === "lobby" && <Lobby s={s} code={code} />}
      {room.status !== "open" && <div className="tv-note" style={{ bottom: "auto", top: "calc(var(--u) * 0.8)" }}>Reconnecting...</div>}
    </>
  );
}

/** Sound cues from state changes. */
function useCues(s: GameView | null, on: boolean) {
  const prev = useRef<GameView | null>(null);
  useEffect(() => {
    const p = prev.current;
    prev.current = s;
    if (!on || !p || !s) return;
    if (Object.keys(s.players).length > Object.keys(p.players).length) sfx.join();
  }, [s, on]);
}

// ------------------------------------------------------------------ lobby

function Lobby({ s, code }: { s: GameView; code: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const joinUrl = `${location.origin}/?code=${code}`;
  useEffect(() => {
    if (canvas.current) QRCode.toCanvas(canvas.current, joinUrl, { width: 300, margin: 1, color: { dark: "#1d1340", light: "#ffffff" } });
  }, [joinUrl]);

  const players = contestants(s);
  const crowd = audience(s);
  const host = actingHost(s);
  const size = players.length > 30 ? " crowd" : players.length > 10 ? " many" : "";
  const need = MIN_PLAYERS - players.length;
  const teams = s.settings.teamMode;

  return (
    <>
      <div className="tv-top">
        <Logo size="calc(var(--u) * 5.4)" />
      </div>
      <div className="lobby-tv">
        <div className="card join-card">
          <div className="label">JOIN AT</div>
          <div className="url">{location.host}</div>
          <div className="label" style={{ marginTop: "calc(var(--u) * 1)" }}>ROOM CODE</div>
          <div className="code-tiles">{code.split("").map((c, i) => <span key={i}>{c}</span>)}</div>
          <canvas ref={canvas} />
        </div>
        <div className="roster">
          <div className="roster-head">
            <span>{players.length === 0 ? (teams ? "Teams" : "Players") : `${players.length} ${teams ? (players.length === 1 ? "team" : "teams") : players.length === 1 ? "player" : "players"}`}</span>
          </div>
          {players.length === 0 ? (
            <div className="roster-empty">Waiting for the first {teams ? "team" : "player"}...</div>
          ) : (
            <div className={`roster-grid${size}`}>
              {players.map((p, i) => (
                <Sticker key={p.id} name={p.name} color={p.color} offline={!p.connected} tag={p.id === s.hostId ? "HOST" : undefined}
                  className="pop" style={{ ["--tilt" as string]: `${((i * 37) % 7) - 3}deg` }} />
              ))}
            </div>
          )}
          {crowd.length > 0 && (
            <div className="audience-row">
              <span>Audience</span>
              {crowd.map((p) => <Sticker key={p.id} name={p.name} color="#fff" offline={!p.connected} className="pop" />)}
            </div>
          )}
        </div>
      </div>
      <div className="tv-foot">
        <div className="status-pill">
          {players.length === 0 ? "First to join is the host" : need > 0 ? <>Need <b>{need}</b> more to start</> : host ? <><b>{s.players[host].name}</b> starts the game</> : "Ready"}
        </div>
      </div>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<TvApp />);
