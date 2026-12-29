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
  private intentionalClose = false;
  private currentRoomCode: string | null = null;
  private lastJoinPayload: { name: string; fruitId: FruitId; masteryLevel: number } | null = null;

  constructor(callbacks: NetCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.intentionalClose = false;
    this.callbacks.onStatusChange('connecting');

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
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
      if (!this.intentionalClose) {
        window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1600);
      }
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
      moveZ: Number(input.moveZ.toFixed(3)),
      aimYaw: Number(input.aimYaw.toFixed(3)),
      aimX: input.aimX !== undefined ? Number(input.aimX.toFixed(2)) : undefined,
      aimY: input.aimY !== undefined ? Number(input.aimY.toFixed(2)) : undefined,
      aimZ: input.aimZ !== undefined ? Number(input.aimZ.toFixed(2)) : undefined,
      block: input.block,
    });
  }

  public sendAction(
    action: CombatAction,
    slot?: AbilitySlot,
    aim?: { x: number; y: number; z: number }
  ): void {
    this.send({
      type: 'action',
      action,
      slot,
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
