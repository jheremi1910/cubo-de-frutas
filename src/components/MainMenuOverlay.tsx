import { useState } from 'react';
import { Globe, Play, Save, Sparkles, Swords, Terminal } from 'lucide-react';
import { FRUITS } from '../game/fruits';
import { MAP_ORDER, MapId, MAPS } from '../game/maps';
import { SaveSlotData } from '../game/types';

interface MainMenuOverlayProps {
  save: SaveSlotData;
  initialRoomCode: string;
  netStatus: 'disconnected' | 'connecting' | 'connected';
  errorMsg: string | null;
  onSelectMap: (mapId: MapId) => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onStartPractice: () => void;
  onStartDevPractice: () => void;
  onOpenFruits: () => void;
  onOpenSave: () => void;
}

export function MainMenuOverlay({
  save,
  initialRoomCode,
  netStatus,
  errorMsg,
  onSelectMap,
  onCreateRoom,
  onJoinRoom,
  onStartPractice,
  onStartDevPractice,
  onOpenFruits,
  onOpenSave,
}: MainMenuOverlayProps) {
  const [joinCode, setJoinCode] = useState(initialRoomCode);
  const fruit = FRUITS[save.selectedFruit];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-5 sm:p-7 pointer-events-none">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 pointer-events-auto">
        <div className="bg-slate-950/88 border border-slate-700 px-4 py-2 rounded-xl flex items-center gap-2">
          <span className="font-display font-extrabold text-xl text-white tracking-tight">
            CuboFrutas Arena
          </span>
          <button
            type="button"
            onClick={onStartDevPractice}
            aria-label="Modo práctica desarrollador"
            title="Práctica Dev (sin NPC)"
            className="w-6 h-6 flex items-center justify-center rounded-md text-slate-500 opacity-25 hover:opacity-100 hover:text-emerald-400 hover:bg-slate-800/80 focus-visible:opacity-100 focus-visible:text-emerald-400 transition-all cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2.5 text-xs sm:text-sm text-white bg-slate-950/88 border border-slate-700 px-4 py-2 rounded-xl font-mono-nums">
          <span>Nv.{save.level}</span>
          <span className="text-slate-600">·</span>
          <span className="text-amber-400 font-semibold">{save.beli} Beli</span>
          <span className="text-slate-600 hidden sm:inline">·</span>
          <span className="hidden sm:inline text-slate-300">
            {save.wins}V / {save.losses}D
          </span>
        </div>
      </div>

      {/* Bottom Unified Menu Dock leaving 3D sunlit island wide open */}
      <div className="flex flex-col items-center gap-4 pointer-events-auto mb-1">
        <div className="text-center max-w-2xl">
          <h1
            className="font-display text-3xl sm:text-5xl font-extrabold text-white tracking-tight"
            style={{
              textWrap: 'balance',
              textShadow: '0 4px 18px rgba(15, 23, 42, 0.78)',
            }}
          >
            Salas online hasta 4 jugadores
          </h1>
          <p
            className="text-xs sm:text-sm text-slate-100 mt-1.5 font-medium"
            style={{ textShadow: '0 2px 10px rgba(15, 23, 42, 0.85)' }}
          >
            {save.playerName} · Fruta equipada:{' '}
            <strong style={{ color: fruit.primaryColor }}>{fruit.name}</strong> ({fruit.passiveName}) ·{' '}
            {netStatus === 'connected' ? 'Servidor en línea' : netStatus === 'connecting' ? 'Conectando...' : 'Sin conexión'}
          </p>
        </div>

        <div className="w-full max-w-[920px] bg-slate-950/92 border border-slate-700 p-3 rounded-2xl shadow-2xl flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Online Room Controls */}
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <button
                type="button"
                onClick={onCreateRoom}
                className="flex items-center gap-2 px-4 py-2.5 text-sm font-extrabold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Globe className="w-4 h-4" />
                Crear Sala Online
              </button>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (joinCode.trim()) onJoinRoom(joinCode);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  maxLength={6}
                  placeholder="Código"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  className="w-24 px-3 py-2 text-sm font-mono-nums uppercase bg-slate-900 border border-slate-600 rounded-xl text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                />
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Unirse
                </button>
              </form>
            </div>

            {/* Practice & Utility Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onStartPractice}
                className="flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Swords className="w-4 h-4" />
                Práctica ({save.settings.botCount} CPU)
              </button>
              <button
                type="button"
                onClick={onOpenFruits}
                className="flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-400" />
                Frutas
              </button>
              <button
                type="button"
                onClick={onOpenSave}
                className="flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white border border-slate-600 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Save className="w-4 h-4 text-sky-400" />
                Guardado
              </button>
            </div>
          </div>

          {/* Compact 4-Map Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800">
            {MAP_ORDER.map((id) => {
              const m = MAPS[id];
              const active = save.settings.selectedMap === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectMap(id)}
                  className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'bg-slate-800 border-white text-white'
                      : 'bg-slate-900/80 border-slate-700/80 text-slate-300 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-xs font-bold truncate"
                      style={{ color: active ? m.accentColor : undefined }}
                    >
                      {m.name}
                    </span>
                    <span className="text-[10px] font-mono-nums text-slate-400 shrink-0">
                      {m.halfX * 2}×{m.halfZ * 2}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 truncate mt-0.5">
                    {m.shortTag}
                  </div>
                </button>
              );
            })}
          </div>

          {errorMsg && (
            <div className="text-xs text-rose-300 px-1">{errorMsg}</div>
          )}
        </div>
      </div>
    </div>
  );
}
