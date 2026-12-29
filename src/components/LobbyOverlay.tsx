import { useState } from 'react';
import { Bot, Check, Copy, LogOut, Play, Trash2, Users } from 'lucide-react';
import { FRUIT_ORDER, FRUITS } from '../game/fruits';
import { MAP_ORDER, MapId, MAPS } from '../game/maps';
import { ABILITY_SLOTS, CpuDifficulty, FruitId, RoomStatePayload } from '../game/types';
import { FruitIcon } from './FruitModal';

interface LobbyOverlayProps {
  room: RoomStatePayload;
  localPlayerId: string;
  selectedFruit: FruitId;
  errorMsg: string | null;
  onSelectFruit: (fruitId: FruitId) => void;
  onAddBot: () => void;
  onRemoveBot: (botId: string) => void;
  onUpdateRoomSettings: (balancedMode: boolean, cpuDifficulty: CpuDifficulty, mapId?: MapId) => void;
  onStartMatch: () => void;
  onLeave: () => void;
}

const SLOT_LABELS = ['J1', 'J2', 'J3', 'J4'];
const SLOT_COLORS = ['#38bdf8', '#f43f5e', '#4ade80', '#facc15'];

export function LobbyOverlay({
  room,
  localPlayerId,
  selectedFruit,
  errorMsg,
  onSelectFruit,
  onAddBot,
  onRemoveBot,
  onUpdateRoomSettings,
  onStartMatch,
  onLeave,
}: LobbyOverlayProps) {
  const [copied, setCopied] = useState(false);
  const isHost = room.hostId === localPlayerId;
  const activeFruit = FRUITS[selectedFruit];

  const handleCopyInvite = () => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?room=${room.code}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4">
      <div className="w-full max-w-4xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-slate-800">
          <div>
            <div className="text-xs text-slate-400">
              Sala Online · Hasta 4 jugadores
            </div>
            <div className="flex items-center gap-3 mt-0.5">
              <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-wider font-mono-nums">
                {room.code}
              </h2>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-600 rounded-lg cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Enlace copiado' : 'Copiar enlace'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onLeave}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Salir de la sala
          </button>
        </div>

        <div className="flex-1 overflow-y-auto arena-scroll p-6 grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Players List (4 Slots) */}
          <div className="md:col-span-5 flex flex-col gap-3">
            <div className="flex items-center justify-between text-xs text-slate-400 font-semibold">
              <span className="flex items-center gap-1.5">
                <Users className="w-4 h-4" />
                Jugadores ({room.members.length}/{room.maxPlayers})
              </span>
              {isHost && room.members.length < room.maxPlayers && (
                <button
                  type="button"
                  onClick={onAddBot}
                  className="flex items-center gap-1 text-amber-400 hover:text-amber-300 cursor-pointer"
                >
                  <Bot className="w-3.5 h-3.5" />
                  + Añadir Bot
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2.5">
              {[0, 1, 2, 3].map((slotIdx) => {
                const member = room.members.find((m) => m.slot === slotIdx);
                if (!member) {
                  return (
                    <div
                      key={slotIdx}
                      className="px-4 py-3 rounded-xl border border-dashed border-slate-700 text-xs text-slate-500 flex items-center justify-between"
                    >
                      <span>Espacio {SLOT_LABELS[slotIdx]} libre</span>
                      <span>Esperando amigo...</span>
                    </div>
                  );
                }
                const f = FRUITS[member.fruitId];
                return (
                  <div
                    key={member.id}
                    className="px-4 py-3 rounded-xl bg-slate-800/80 border border-slate-700 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-950 shrink-0"
                        style={{ backgroundColor: f.primaryColor }}
                      >
                        <FruitIcon id={member.fruitId} className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className="text-xs font-mono-nums font-bold"
                            style={{ color: SLOT_COLORS[slotIdx] }}
                          >
                            {SLOT_LABELS[slotIdx]}
                          </span>
                          <span className="font-semibold text-sm text-white truncate">
                            {member.name}
                          </span>
                          {member.isHost && (
                            <span className="text-[10px] text-amber-400">Anfitrión</span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400">
                          {f.name} · {member.isBot ? 'CPU' : member.id === localPlayerId ? 'Tú' : 'En línea'}
                        </div>
                      </div>
                    </div>

                    {isHost && member.isBot && (
                      <button
                        type="button"
                        onClick={() => onRemoveBot(member.id)}
                        aria-label="Quitar bot"
                        className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Room Balance Settings */}
            <div className="mt-2 pt-3 border-t border-slate-800 flex flex-col gap-3">
              <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer">
                <span>Modo Equilibrado (stats iguales)</span>
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={room.balancedMode}
                  onChange={(e) => onUpdateRoomSettings(e.target.checked, room.cpuDifficulty)}
                  className="w-4 h-4 accent-sky-400"
                />
              </label>

              {isHost && (
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Nivel de Bots</span>
                  <div className="flex gap-1 bg-slate-800 p-0.5 rounded-lg">
                    {(['facil', 'normal', 'dificil'] as CpuDifficulty[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => onUpdateRoomSettings(room.balancedMode, d, room.mapId)}
                        className={`px-2 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                          room.cpuDifficulty === d
                            ? 'bg-amber-400 text-slate-950'
                            : 'text-slate-300'
                        }`}
                      >
                        {d === 'facil' ? 'Fácil' : d === 'dificil' ? 'Difícil' : 'Normal'}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Map Picker (host selects; all members see active map) */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs text-slate-300">
                  <span>Mapa de combate</span>
                  <span className="text-[11px] font-mono-nums text-slate-400">
                    {MAPS[room.mapId].halfX * 2}×{MAPS[room.mapId].halfZ * 2}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {MAP_ORDER.map((id) => {
                    const m = MAPS[id];
                    const active = room.mapId === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateRoomSettings(room.balancedMode, room.cpuDifficulty, id)}
                        className={`text-left px-2.5 py-2 rounded-lg border text-[11px] transition-colors ${
                          isHost ? 'cursor-pointer' : 'cursor-default'
                        } ${
                          active
                            ? 'bg-slate-800 border-white text-white'
                            : 'bg-slate-900/70 border-slate-700 text-slate-400 hover:border-slate-500'
                        }`}
                      >
                        <div className="font-semibold truncate" style={{ color: active ? m.accentColor : undefined }}>
                          {m.name}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">{m.shortTag}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Direct Fruit Picker with Conditions */}
          <div className="md:col-span-7 flex flex-col gap-3">
            <div className="text-xs font-semibold text-slate-400">
              Selecciona tu Fruta
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {FRUIT_ORDER.map((id) => {
                const f = FRUITS[id];
                const active = selectedFruit === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectFruit(id)}
                    className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                      active
                        ? 'bg-slate-800 border-white shadow-md'
                        : 'bg-slate-800/40 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-950 shrink-0"
                        style={{ backgroundColor: f.primaryColor }}
                      >
                        <FruitIcon id={id} className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="font-display font-bold text-sm text-white leading-tight">
                          {f.name}
                        </div>
                        <div className="text-[11px] text-slate-400">{f.element}</div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Active Fruit Conditions Card */}
            <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 mt-1 flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className="font-display text-lg font-extrabold"
                  style={{ color: activeFruit.primaryColor }}
                >
                  {activeFruit.name} · {activeFruit.passiveName}
                </span>
                <span className="text-[11px] text-slate-400 font-mono-nums">
                  {activeFruit.maxHp.toLocaleString('es-ES')} HP · {activeFruit.maxEnergy.toLocaleString('es-ES')} EN
                </span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {activeFruit.passiveCondition}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-3 gap-y-2.5 pt-2 border-t border-slate-800/80 text-[11px]">
                {ABILITY_SLOTS.map((slot) => {
                  const roleTag =
                    slot === 'V' ? ' (Ult)' : slot === 'B' ? ' (Mov)' : '';
                  return (
                    <div key={slot}>
                      <div className="font-semibold text-white">
                        {slot}{roleTag}: {activeFruit.abilities[slot].name}
                      </div>
                      <div className="text-slate-400 mt-0.5 leading-snug">
                        {activeFruit.abilities[slot].conditionText}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-rose-300 min-h-[1rem]">
            {errorMsg ||
              (!isHost
                ? 'Esperando a que el anfitrión inicie la partida...'
                : room.members.length < 2
                ? 'Invita a un amigo con el código o añade un Bot para empezar.'
                : '')}
          </div>
          {isHost && (
            <button
              type="button"
              disabled={room.members.length < 2}
              onClick={onStartMatch}
              className="flex items-center gap-2 px-6 py-2.5 text-sm font-extrabold bg-emerald-500 hover:bg-emerald-400 disabled:bg-slate-700 disabled:text-slate-400 text-slate-950 rounded-xl transition-colors cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Iniciar Partida
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
