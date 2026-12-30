import {
  AbilitySlot,
  CombatAction,
  CpuDifficulty,
  FruitId,
  MatchEndResult,
  NetWorldSnapshot,
  PlayerInputState,
  RoomStatePayload,
} from './types';
import type { MapId } from './maps';

export interface NetCallbacks {
  onStatusChange: (status: 'disconnected' | 'connecting' | 'connected') => void;
  onWelcome: (playerId: string) => void;
  onRoomState: (room: RoomStatePayload | null) => void;
  onMatchStart: (room: RoomStatePayload) => void;
  onSnapshot: (snapshot: NetWorldSnapshot) => void;
  onMatchEnd: (result: MatchEndResult) => void;
  onError: (message: string) => void;
}

export class ArenaNetClient {
  private ws: WebSocket | null = null;
  private callbacks: NetCallbacks;
  private reconnectTimer = 0;
  private reconnectAttempt = 0;
  private hasOpenedOnce = false;
  private intentionalClose = false;
  private currentRoomCode: string | null = null;
  private lastJoinPayload: { name: string; fruitId: FruitId; masteryLevel: number } | null = null;

  constructor(callbacks: NetCallbacks) {
    this.callbacks = callbacks;
  }

  private getConfiguredWsUrl(): string | null {
    const envUrl = (
      import.meta as unknown as { env?: Record<string, string | undefined> }
    ).env?.VITE_WS_URL?.trim();
    return envUrl ? envUrl : null;
  }

  private resolveWsUrl(): string | null {
    const envUrl = this.getConfiguredWsUrl();
    if (envUrl) return envUrl;
    if (typeof window === 'undefined') return null;
    const { protocol, hostname, port, host } = window.location;
    // Skip implicit local /ws connections inside file://, Android WebView, Capacitor, or APK wrappers.
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    const isEmbeddedWebView =
      protocol === 'file:' ||
      protocol === 'capacitor:' ||
      protocol === 'content:' ||
      protocol === 'about:' ||
      hostname === 'appassets.androidplatform.net' ||
      ((hostname === 'localhost' || hostname === '127.0.0.1') && !port) ||
      /; wv\)/i.test(ua);
    if (isEmbeddedWebView || !host) {
      return null;
    }
    const wsProtocol = protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProtocol}//${host}/ws`;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const url = this.resolveWsUrl();
    if (!url) {
      this.callbacks.onStatusChange('disconnected');
      return;
    }
    this.intentionalClose = false;
    this.callbacks.onStatusChange('connecting');

    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch {
      this.callbacks.onStatusChange('disconnected');
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.hasOpenedOnce = true;
      this.reconnectAttempt = 0;
      this.callbacks.onStatusChange('connected');
      if (this.currentRoomCode && this.lastJoinPayload) {
        this.send({
          type: 'join_room',
          code: this.currentRoomCode,
          ...this.lastJoinPayload,
        });
      }
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as {
          type: string;
          playerId?: string;
          room?: RoomStatePayload;
          snapshot?: NetWorldSnapshot;
          result?: MatchEndResult;
          message?: string;
        };
        if (msg.type === 'welcome' && msg.playerId) {
          this.callbacks.onWelcome(msg.playerId);
        } else if (msg.type === 'room_state' && msg.room) {
          this.currentRoomCode = msg.room.code;
          this.callbacks.onRoomState(msg.room);
        } else if (msg.type === 'match_start' && msg.room) {
          this.callbacks.onMatchStart(msg.room);
        } else if (msg.type === 'snapshot' && msg.snapshot) {
          this.callbacks.onSnapshot(msg.snapshot);
        } else if (msg.type === 'match_end' && msg.result) {
          this.callbacks.onMatchEnd(msg.result);
        } else if (msg.type === 'left_room') {
          this.currentRoomCode = null;
          this.callbacks.onRoomState(null);
        } else if (msg.type === 'error' && msg.message) {
          this.callbacks.onError(msg.message);
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.callbacks.onStatusChange('disconnected');
      if (this.intentionalClose) return;
      // Avoid endless reconnect loops when running a static build without VITE_WS_URL or live server.
      if (!this.getConfiguredWsUrl() && !this.hasOpenedOnce && this.reconnectAttempt >= 1) {
        return;
      }
      window.clearTimeout(this.reconnectTimer);
      const delay = Math.min(10000, 1600 * Math.pow(1.6, this.reconnectAttempt));
      this.reconnectAttempt = Math.min(5, this.reconnectAttempt + 1);
      this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
    };

    ws.onerror = () => {
      ws.close();
    };
  }

  private send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public createRoom(
    name: string,
    fruitId: FruitId,
    masteryLevel: number,
    balancedMode: boolean,
    cpuDifficulty: CpuDifficulty,
    mapId: MapId = 'oasis'
  ): void {
    this.lastJoinPayload = { name, fruitId, masteryLevel };
    this.send({
      type: 'create_room',
      name,
      fruitId,
      masteryLevel,
      balancedMode,
      cpuDifficulty,
      mapId,
    });
  }

  public joinRoom(code: string, name: string, fruitId: FruitId, masteryLevel: number): void {
    const clean = code.trim().toUpperCase().slice(0, 6);
    this.currentRoomCode = clean;
    this.lastJoinPayload = { name, fruitId, masteryLevel };
    this.send({
      type: 'join_room',
      code: clean,
      name,
      fruitId,
      masteryLevel,
    });
  }

  public leaveRoom(): void {
    this.currentRoomCode = null;
    this.send({ type: 'leave_room' });
    this.callbacks.onRoomState(null);
  }

  public updateMember(fruitId: FruitId, name: string, ready: boolean, masteryLevel: number): void {
    this.lastJoinPayload = { name, fruitId, masteryLevel };
    this.send({ type: 'update_member', fruitId, name, ready, masteryLevel });
  }

  public updateRoomSettings(
    balancedMode: boolean,
    cpuDifficulty: CpuDifficulty,
    mapId?: MapId
  ): void {
    this.send({ type: 'update_room_settings', balancedMode, cpuDifficulty, mapId });
  }

  public addBot(): void {
    this.send({ type: 'add_bot' });
  }

  public removeBot(botId: string): void {
    this.send({ type: 'remove_bot', botId });
  }

  public startMatch(): void {
    this.send({ type: 'start_match' });
  }

  public returnToLobby(): void {
    this.send({ type: 'return_lobby' });
  }

  public sendInput(input: PlayerInputState): void {
    this.send({
      type: 'input',
      moveX: Number(input.moveX.toFixed(3)),
      moveY: input.moveY !== undefined ? Number(input.moveY.toFixed(3)) : 0,
      moveZ: Number(input.moveZ.toFixed(3)),
      aimYaw: Number(input.aimYaw.toFixed(3)),
      aimX: input.aimX !== undefined ? Number(input.aimX.toFixed(2)) : undefined,
      aimY: input.aimY !== undefined ? Number(input.aimY.toFixed(2)) : undefined,
      aimZ: input.aimZ !== undefined ? Number(input.aimZ.toFixed(2)) : undefined,
      block: input.block,
      holdSkill: Boolean(input.holdSkill),
    });
  }

  public sendAction(
    action: CombatAction,
    slot?: AbilitySlot,
    aim?: { x: number; y: number; z: number },
    chargeRatio = 0
  ): void {
    this.send({
      type: 'action',
      action,
      slot,
      chargeRatio: Number(Math.max(0, Math.min(1, chargeRatio)).toFixed(2)),
      aimX: aim ? Number(aim.x.toFixed(2)) : undefined,
      aimY: aim ? Number(aim.y.toFixed(2)) : undefined,
      aimZ: aim ? Number(aim.z.toFixed(2)) : undefined,
    });
  }

  public disconnect(): void {
    this.intentionalClose = true;
    window.clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
