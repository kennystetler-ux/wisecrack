// Cloudflare Worker: routes requests and hosts one Durable Object per game room.
import { DurableObject } from "cloudflare:workers";
import { contestants, createGame, findByName, isStage, nextDeadline, reduce, viewFor } from "../shared/engine";
import { buildDeck } from "../shared/prompts";
import { handleAdmin, loadPrompts } from "./admin";
import { CODE_LETTERS, isRoomCode, type ClientMessage, type ServerMessage } from "../shared/protocol";
import { DEFAULT_SETTINGS, STAGE_PROMPTS, type Action, type GameState, type Prompt } from "../shared/types";
import { fromHost, listRoom, refuseHost, type LobbyEnv } from "./lobby";

export interface Env extends LobbyEnv {
  ROOMS: DurableObjectNamespace<Room>;
  DB: D1Database;
  ADMIN_PASSWORD?: string;
}

type Attachment = { role: "tv" | "player"; playerId: string | null; token: string | null };

/** Rooms nobody is connected to are deleted this long after their last action. */
const IDLE_CLEANUP_MS = 2 * 60 * 60 * 1000;
const MAX_MESSAGE_BYTES = 16 * 1024;
/** Who is online is rebuilt from the open sockets whenever the room wakes, so these changes aren't saved. */
const UNSAVED = new Set<Action["type"]>(["connect", "disconnect"]);
/**
 * Stage shows: crowd actions (audience joins, votes, connects) update the acting phone at
 * once, but the save and the update to every other screen wait up to this long, so a
 * room of hundreds re-sends the game about once a second instead of once per tap.
 */
const CROWD_FLUSH_MS = 1000;
/** Big living rooms batch the same way, but quicker. Smaller rooms always update at once. */
const BIG_ROOM = 20;
const BIG_ROOM_FLUSH_MS = 250;
const CROWD_ACTIONS = new Set<Action["type"]>([
  "join", "connect", "disconnect", "stageVote", "finalVote", "vote", "answer", "finalAnswer",
]);
/** Close codes 4000-4998 tell a screen to stop reconnecting. */
const CLOSE_ROOM_GONE = 4004;

/** A seat whose phone has been silent this long can be taken back by name (see `silent`). */
const SILENT_MS = 30_000;
/** If saving fails (the day's free allowance ran out, say), the room is still in memory, so the game goes on. */
async function kept(write: () => Promise<unknown>): Promise<boolean> {
  try { await write(); return true; } catch (e) { console.error("Couldn't save the room:", e); return false; }
}
/** One bad message, or a bug in one move, must not take the whole room down. */
function tryMove<T>(move: () => T): T | null {
  try { return move(); } catch (e) { console.error("A move went wrong:", e); return null; }
}

const ID_RE = /^[A-Za-z0-9_-]{8,48}$/;

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join("");
}

/** What a room keeps in storage under "room": one row written per real game change. */
interface Saved { game: GameState; lastActivity: number }

/**
 * One game room. Cost rules this class follows (see REALTIME-GUIDE.md):
 * - Screens hold one hibernatable WebSocket each; the server pushes state, nobody polls.
 * - "ping" is answered by the runtime's auto-response, so heartbeats never wake the room.
 * - One storage row per real game change; connects and disconnects aren't saved.
 * - One alarm at the next real deadline; it is only rewritten when that time changes,
 *   and it is never set in the past (an alarm in the past fires again at once, forever).
 */
export class Room extends DurableObject<Env> {
  private game: GameState | null = null;
  private tokens: Record<string, string> = {};
  private lastActivity = Date.now();
  /** The alarm time currently set in storage, so an unchanged alarm isn't written again. */
  private alarmAt: number | null = null;
  /** A batched save and broadcast is waiting (crowd actions). */
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Answered by the runtime without waking this object or billing a request.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<Saved>("room");
      if (saved) {
        this.game = saved.game;
        // Rooms saved before a setting existed get its default.
        this.game.settings = { ...DEFAULT_SETTINGS, ...this.game.settings };
        // Rooms saved mid-game with the old two-round deck.
        const old = this.game.deck as unknown as { r1?: Prompt[]; r2?: Prompt[]; rounds?: Prompt[][] } | null;
        if (old && !old.rounds) old.rounds = [old.r1 ?? [], old.r2 ?? []];
        this.lastActivity = saved.lastActivity;
      }
      this.tokens = (await ctx.storage.get<Record<string, string>>("tokens")) ?? {};
      this.alarmAt = await ctx.storage.getAlarm();
      this.syncConnected();
    });
  }

  /** Marks players online exactly when one of their sockets is open. */
  private syncConnected() {
    if (!this.game) return;
    const online = new Set<string>();
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att?.playerId && ws.readyState === WebSocket.OPEN) online.add(att.playerId);
    }
    for (const p of Object.values(this.game.players)) p.connected = online.has(p.id);
  }

  /** Creates the game in this room. Returns false if the code is already taken. */
  async init(code: string): Promise<boolean> {
    if (this.game) return false;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    this.game = createGame(code, seed);
    this.lastActivity = Date.now();
    await this.save();
    await this.schedule();
    return true;
  }

  async info() {
    if (!this.game) return { exists: false as const };
    return {
      exists: true as const,
      screens: this.screens(), used: this.lastActivity,
      phase: this.game.phase,
      teamMode: this.game.settings.teamMode,
      // Stage shows with a host: the audience joins without a name.
      quickJoin: this.game.settings.mode === "stage" && !!this.game.hostId,
    };
  }

  /** Screens that are really there: one that stopped checking in only looks connected. */
  private screens(): number {
    return this.ctx.getWebSockets().filter((ws) => {
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(ws);
      return ws.readyState === WebSocket.OPEN && (!heard || Date.now() - heard.getTime() < 90_000);
    }).length;
  }

  /** The host closed this room from the lobby's Open Games list. */
  async shut(): Promise<void> {
    if (!this.game) return;
    this.cancelFlush();
    this.tokens = {};
    this.game = null;
    this.alarmAt = null;
    for (const ws of this.ctx.getWebSockets()) {
      this.send(ws, { t: "closed", reason: "This room has closed." });
      try { ws.close(CLOSE_ROOM_GONE, "closed"); } catch { /* gone */ }
    }
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected a WebSocket", { status: 426 });
    const url = new URL(request.url);
    const role = url.searchParams.get("role") === "tv" ? "tv" : "player";
    const pid = url.searchParams.get("pid");
    const token = url.searchParams.get("token");

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);

    // Refusals: accept (non-hibernating, it's about to close), explain, and close with a
    // "stop" code. A plain 404 looks like a network blip and the screen would retry forever.
    // The close waits a moment: closing before the handshake finishes makes browsers report
    // a failed connection (1006) without delivering the message.
    const refuse = (reason: string, code: number) => {
      server.accept();
      this.send(server, { t: "closed", reason });
      setTimeout(() => server.close(code, reason.slice(0, 100)), 250);
      return new Response(null, { status: 101, webSocket: client });
    };
    if (!this.game) return refuse("This room has closed.", CLOSE_ROOM_GONE);
    if (role === "player") {
      if (!pid || !token || !ID_RE.test(pid) || !ID_RE.test(token)) return refuse("Bad player id.", 4000);
      if (this.tokens[pid] && this.tokens[pid] !== token) return refuse("That seat belongs to another phone.", 4001);
    }
    this.ctx.acceptWebSocket(server);
    const att: Attachment = { role, playerId: role === "player" ? pid : null, token: role === "player" ? token : null };
    server.serializeAttachment(att);

    if (att.playerId && this.game.players[att.playerId]) {
      await this.apply({ type: "connect", playerId: att.playerId });
    }
    this.sendState(server, att);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE_BYTES || !this.game) return;
    if (raw === "ping") return; // normally answered by the auto-response before reaching here
    let msg: ClientMessage;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    const att = ws.deserializeAttachment() as Attachment;
    switch (msg.t) {
      case "join": {
        if (att.role !== "player" || !att.playerId || !att.token || typeof msg.name !== "string") return;
        // Rejoining by name (a new browser, cleared storage): hand this phone the old seat,
        // score and all. In the lobby only an offline seat can be taken, so two kids who
        // type the same name don't swap places; once the game is on, a name means that seat.
        // (A blank name is a stage-show audience member joining: never a seat takeover.)
        const seat = msg.name.trim() ? findByName(this.game, msg.name) : undefined;
        if (seat && seat.id !== att.playerId && (!seat.connected || this.game.phase !== "lobby" || this.silent(seat.id))) {
          this.tokens[seat.id] = att.token;
          await kept(() => this.ctx.storage.put("tokens", this.tokens));
          this.closePlayer(seat.id, "You rejoined on another phone.", ws);
          this.send(ws, { t: "seat", pid: seat.id });
          return;
        }
        if (!this.tokens[att.playerId]) {
          this.tokens[att.playerId] = att.token;
          await kept(() => this.ctx.storage.put("tokens", this.tokens));
        }
        await this.apply({ type: "join", playerId: att.playerId, name: msg.name, volunteer: msg.player === true }, ws);
        return;
      }
      case "act": {
        if (att.role !== "player" || !att.playerId || !this.game.players[att.playerId]) return;
        const action = { ...(msg.action ?? {}), playerId: att.playerId } as Action;
        if (action.type === "tick" || action.type === "join" || action.type === "connect" || action.type === "disconnect") return;
        // The server picks the prompts, never a phone.
        if (action.type === "start") {
          const deck = await this.dealDeck();
          if (!deck) return this.send(ws, { t: "error", message: "Couldn't load the prompts. Tap Start again." });
          action.deck = deck;
        }
        await this.apply(action, ws);
        if (action.type === "kick" && !this.game.players[action.targetId]) {
          delete this.tokens[action.targetId];
          await kept(() => this.ctx.storage.put("tokens", this.tokens));
          this.closePlayer(action.targetId, "The host took you out of the game.");
        }
        return;
      }
    }
  }

  /** Every screen answers a ping about every 10 s; one silent for this long has almost surely gone, even if its socket looks open. */
  private silent(playerId: string) {
    return this.ctx.getWebSockets().every((ws) => {
      if ((ws.deserializeAttachment() as Attachment | null)?.playerId !== playerId || ws.readyState !== WebSocket.OPEN) return true;
      const heard = this.ctx.getWebSocketAutoResponseTimestamp(ws);
      return !!heard && Date.now() - heard.getTime() > SILENT_MS;
    });
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, "bye");
    } catch {
      /* already closed */
    }
    await this.onSocketGone(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.onSocketGone(ws);
  }

  private async onSocketGone(ws: WebSocket) {
    const att = ws.deserializeAttachment() as Attachment | null;
    if (!att?.playerId || !this.game?.players[att.playerId]) return;
    const stillHere = this.ctx.getWebSockets().some((other) => {
      if (other === ws || other.readyState !== WebSocket.OPEN) return false;
      return (other.deserializeAttachment() as Attachment | null)?.playerId === att.playerId;
    });
    if (!stillHere) await this.apply({ type: "disconnect", playerId: att.playerId });
  }

  async alarm() {
    this.alarmAt = null; // this alarm has fired; it is no longer set
    if (!this.game) return;
    const now = Date.now();
    const open = this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN).length;
    if (now - this.lastActivity >= IDLE_CLEANUP_MS && open === 0) {
      await this.ctx.storage.deleteAll();
      this.game = null;
      return;
    }
    // Catch up on every deadline that has passed (normally just one).
    for (let i = 0; i < 10; i++) {
      const due = nextDeadline(this.game);
      if (due === null || due > Date.now()) break;
      const before = this.game.seq;
      await this.apply({ type: "tick" }, undefined, false);
      if (this.game.seq === before) break;
    }
    // If a deadline is still in the past, ticking can't move it: don't re-arm on it.
    const stuck = (nextDeadline(this.game) ?? Infinity) <= Date.now();
    await this.schedule(stuck);
  }

  // ------------------------------------------------------------ internals

  /** Prompts for a new game from the bank, preferring ones this room hasn't played yet. null: the bank didn't answer. */
  private async dealDeck() {
    const g = this.game!;
    let pool: Awaited<ReturnType<typeof loadPrompts>> = [];
    try {
      const late = new Promise<never>((_, no) => setTimeout(() => no(new Error("too slow")), 8000));
      pool = await Promise.race([loadPrompts(this.env.DB, g.settings.tier), late]);
    } catch (e) {
      console.error("Couldn't read the prompt bank.", e);
      return null;
    }
    // Living room: one prompt per player per lap of the ring. Stage show: a fixed few per lap.
    const perRound = (isStage(g) ? STAGE_PROMPTS : contestants(g).length) * g.settings.laps;
    return buildDeck(pool, perRound, g.settings.rounds, g.settings.tier, Math.random, new Set(g.seen ?? []));
  }

  private async apply(action: Action, ws?: WebSocket, reschedule = true) {
    if (!this.game) return;
    const now = Date.now();
    const game = this.game;
    const result = tryMove(() => reduce(game, action, now)) ?? { state: game, error: "That didn't work. Try again." };
    if (result.error) {
      if (ws) this.send(ws, { t: "error", message: result.error });
      return;
    }
    if (result.state === this.game) return;
    const before = this.game;
    this.game = result.state;
    if (action.type !== "tick" && action.type !== "disconnect") this.lastActivity = now;
    // A crowd action that didn't move the game on: answer the phone now, batch the rest.
    const wait = isStage(this.game) ? CROWD_FLUSH_MS : Object.keys(this.game.players).length > BIG_ROOM ? BIG_ROOM_FLUSH_MS : 0;
    const sameMoment = before.phase === this.game.phase && nextDeadline(before) === nextDeadline(this.game);
    if (wait && sameMoment && CROWD_ACTIONS.has(action.type)) {
      if (ws) {
        const att = ws.deserializeAttachment() as Attachment | null;
        if (att) this.sendState(ws, att);
      }
      if (!UNSAVED.has(action.type)) this.dirty = true;
      this.flushTimer ??= setTimeout(() => { void kept(() => this.flush()); }, wait);
      return;
    }
    this.cancelFlush();
    if (!UNSAVED.has(action.type) || this.dirty) await this.save();
    this.dirty = false;
    if (reschedule) await this.schedule();
    this.broadcastState();
  }

  /** Sends the batched crowd changes: one save (if needed) and one update to every screen. */
  private async flush() {
    this.flushTimer = null;
    if (!this.game) return;
    if (this.dirty) await this.save();
    this.dirty = false;
    this.broadcastState();
  }

  private cancelFlush() {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
  }

  /** One row per real change. */
  private async save() {
    if (!this.game) return;
    const saved: Saved = { game: this.game, lastActivity: this.lastActivity };
    await kept(() => this.ctx.storage.put("room", saved));
  }

  /**
   * Sets the one alarm: the next game deadline, or the idle-cleanup check.
   * Each setAlarm() is a row written, so it is skipped when the time hasn't changed.
   */
  private async schedule(ignoreDeadline = false) {
    if (!this.game) return;
    const now = Date.now();
    const due = ignoreDeadline ? null : nextDeadline(this.game);
    let cleanup = this.lastActivity + IDLE_CLEANUP_MS;
    // A room past its idle time but with screens still open is checked again later,
    // never "now": an alarm in the past fires immediately and would loop.
    if (cleanup <= now) cleanup = now + IDLE_CLEANUP_MS;
    const target = due !== null ? Math.max(now + 50, Math.min(due, cleanup)) : cleanup;
    // The idle check moves later with every tap. An alarm that's a bit early just looks
    // again, so it is left alone instead of writing a row per tap.
    const soonEnough = due === null && this.alarmAt !== null && this.alarmAt > now + IDLE_CLEANUP_MS / 2;
    if (target === this.alarmAt || soonEnough) return;
    this.alarmAt = target;
    if (!(await kept(() => this.ctx.storage.setAlarm(target)))) this.alarmAt = null;
  }

  /**
   * Tells a player's screens (but `except`) why they're done here and detaches them from
   * the seat. The phone closes its own end on that message: a close started by the server
   * leaves the socket half-closed until the browser gives up on it.
   */
  private closePlayer(playerId: string, reason: string, except?: WebSocket) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att?.playerId !== playerId) continue;
      ws.serializeAttachment({ role: "player", playerId: null, token: null } satisfies Attachment);
      this.send(ws, { t: "closed", reason });
    }
  }

  private send(ws: WebSocket, msg: ServerMessage) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already gone */
    }
  }

  private sendState(ws: WebSocket, att: Attachment) {
    if (!this.game) return;
    const viewer = att.role === "tv" ? "tv" : att.playerId ?? "tv";
    const you = att.playerId && this.game.players[att.playerId] ? att.playerId : null;
    this.send(ws, { t: "state", state: viewFor(this.game, viewer), you, serverNow: Date.now() });
  }

  private broadcastState() {
    for (const ws of this.ctx.getWebSockets()) {
      const att = ws.deserializeAttachment() as Attachment | null;
      if (att) this.sendState(ws, att);
    }
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const roomStub = (env: Env, code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const refused = await refuseHost(request, env);
      if (refused) return refused;
      for (let i = 0; i < 8; i++) {
        const code = randomCode();
        if (await roomStub(env, code).init(code)) {
          ctx.waitUntil(listRoom(request, env, code));
          return json({ code });
        }
      }
      return json({ error: "Couldn't find a free room code. Try again." }, 503);
    }

    const info = url.pathname.match(/^\/api\/rooms\/([A-Za-z]{4})$/);
    // The lobby closes a room this way. Needs the host passcode, like opening one.
    if (info && request.method === "DELETE") {
      const refused = await refuseHost(request, env);
      if (refused) return refused;
      const code = info[1].toUpperCase();
      if (isRoomCode(code)) await roomStub(env, code).shut();
      return json({ closed: true });
    }
    if (info && request.method === "GET") {
      const code = info[1].toUpperCase();
      if (!isRoomCode(code)) return json({ exists: false });
      return json(await roomStub(env, code).info());
    }

    const ws = url.pathname.match(/^\/ws\/([A-Za-z]{4})$/);
    if (ws) {
      const code = ws[1].toUpperCase();
      // A host's screen coming back puts its room on the lobby's list, in case it isn't there.
      if (isRoomCode(code) && fromHost(request)) ctx.waitUntil(listRoom(request, env, code));
      if (!isRoomCode(code)) return new Response("Bad room code", { status: 400 });
      return roomStub(env, code).fetch(request);
    }

    if (url.pathname.startsWith("/api/admin/")) {
      try {
        return await handleAdmin(request, env, url.pathname);
      } catch (e) {
        console.error(e);
        return json({ error: "Something went wrong on the server." }, 500);
      }
    }

    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    // Pages and files are served before this Worker runs, so anything else doesn't exist.
    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
