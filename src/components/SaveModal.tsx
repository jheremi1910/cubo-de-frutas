import { useRef, useState } from 'react';
import { Download, RotateCcw, Upload, X } from 'lucide-react';
import { FRUITS } from '../game/fruits';
import { exportSlotJson, xpForNextLevel } from '../game/storage';
import { CpuDifficulty, SaveSlotData } from '../game/types';

interface SaveModalProps {
  activeSlot: SaveSlotData;
  allSlots: SaveSlotData[];
  onSwitchSlot: (index: number) => void;
  onUpdateSlot: (next: SaveSlotData) => void;
  onImportJson: (jsonText: string) => boolean;
  onResetSlot: (index: number) => void;
  onClose: () => void;
}

export function SaveModal({
  activeSlot,
  allSlots,
  onSwitchSlot,
  onUpdateSlot,
  onImportJson,
  onResetSlot,
  onClose,
}: SaveModalProps) {
  const [confirmReset, setConfirmReset] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const nextXp = xpForNextLevel(activeSlot.level);

  const handleExport = () => {
    const json = exportSlotJson(activeSlot);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cubofrutas_ranura_${activeSlot.slotIndex + 1}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMsg('Copia de seguridad descargada.');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ok = onImportJson(String(reader.result || ''));
      setStatusMsg(ok ? 'Datos importados correctamente.' : 'Archivo JSON no válido.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="font-display text-2xl font-bold text-white tracking-tight">
              Guardado y Ajustes
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Progreso, Beli, maestrías y preferencias guardadas en este dispositivo.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto arena-scroll p-6 flex flex-col gap-6">
          {/* Save Slots */}
          <div>
            <div className="text-xs font-semibold text-slate-400 mb-2.5">
              Ranuras de Guardado Local
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {allSlots.map((slot) => {
                const isActive = slot.slotIndex === activeSlot.slotIndex;
                return (
                  <button
                    key={slot.slotIndex}
                    type="button"
                    onClick={() => {
                      onSwitchSlot(slot.slotIndex);
                      setConfirmReset(false);
                      setStatusMsg(`Ranura ${slot.slotIndex + 1} cargada.`);
                    }}
                    className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-slate-800 border-sky-400'
                        : 'bg-slate-800/40 border-slate-700/80 hover:border-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-300">
                        Ranura {slot.slotIndex + 1}
                      </span>
                      {isActive && <span className="text-sky-400 font-semibold">Activa</span>}
                    </div>
                    <div className="font-display font-bold text-lg text-white mt-1 truncate">
                      {slot.playerName}
                    </div>
                    <div className="text-xs text-slate-400 font-mono-nums mt-1">
                      Nv.{slot.level} · {slot.beli} Beli · {slot.wins}V/{slot.losses}D
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Profile & Settings */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 border-t border-slate-800 pt-5">
            <div className="flex flex-col gap-4">
              <div className="text-sm font-semibold text-white">Perfil del Jugador</div>
              <label className="flex flex-col gap-1">
                <span className="text-xs text-slate-400">Nombre visible en salas online</span>
                <input
                  type="text"
                  maxLength={16}
                  value={activeSlot.playerName}
                  onChange={(e) =>
                    onUpdateSlot({ ...activeSlot, playerName: e.target.value || 'Pirata' })
                  }
                  className="px-3 py-2 text-sm bg-slate-950 border border-slate-700 rounded-lg text-white focus:outline-none focus:border-sky-400"
                />
              </label>

              <div className="grid grid-cols-3 gap-3 pt-1">
                <div>
                  <div className="text-xs text-slate-400">Nivel</div>
                  <div className="font-mono-nums text-xl font-bold text-white">
                    {activeSlot.level}
                  </div>
                  <div className="text-[11px] font-mono-nums text-slate-400">
                    {activeSlot.xp}/{nextXp} XP
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Recompensa</div>
                  <div className="font-mono-nums text-xl font-bold text-amber-400">
                    {activeSlot.bounty.toLocaleString('es-ES')}
                  </div>
                  <div className="text-[11px] text-slate-400">Bounty</div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Racha</div>
                  <div className="font-mono-nums text-xl font-bold text-emerald-400">
                    {activeSlot.winStreak}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Mejor: {activeSlot.bestStreak}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3">
              <div className="text-sm font-semibold text-white">Ajustes y Controles</div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-slate-200">Controles táctiles</span>
                <div className="flex gap-1 p-1 bg-slate-800 rounded-lg">
                  {(
                    [
                      ['auto', 'Auto'],
                      ['always', 'Siempre'],
                      ['off', 'No'],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() =>
                        onUpdateSlot({
                          ...activeSlot,
                          settings: { ...activeSlot.settings, touchControlsMode: val },
                        })
                      }
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                        activeSlot.settings.touchControlsMode === val
                          ? 'bg-sky-500 text-slate-950'
                          : 'text-slate-300'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-slate-200">Rivales CPU en Práctica</span>
                <div className="flex gap-1 p-1 bg-slate-800 rounded-lg">
                  {[1, 2, 3].map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() =>
                        onUpdateSlot({
                          ...activeSlot,
                          settings: { ...activeSlot.settings, botCount: count },
                        })
                      }
                      className={`px-3 py-1 text-xs font-semibold rounded-md font-mono-nums cursor-pointer ${
                        activeSlot.settings.botCount === count
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-300'
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-slate-200">Dificultad CPU</span>
                <div className="flex gap-1 p-1 bg-slate-800 rounded-lg">
                  {(['facil', 'normal', 'dificil'] as CpuDifficulty[]).map((diff) => (
                    <button
                      key={diff}
                      type="button"
                      onClick={() =>
                        onUpdateSlot({
                          ...activeSlot,
                          settings: { ...activeSlot.settings, cpuDifficulty: diff },
                        })
                      }
                      className={`px-2.5 py-1 text-xs font-semibold rounded-md cursor-pointer ${
                        activeSlot.settings.cpuDifficulty === diff
                          ? 'bg-amber-400 text-slate-950'
                          : 'text-slate-300'
                      }`}
                    >
                      {diff === 'facil' ? 'Fácil' : diff === 'dificil' ? 'Difícil' : 'Normal'}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                <span className="text-sm text-slate-200">Modo Equilibrado</span>
                <input
                  type="checkbox"
                  checked={activeSlot.settings.balancedMode}
                  onChange={(e) =>
                    onUpdateSlot({
                      ...activeSlot,
                      settings: { ...activeSlot.settings, balancedMode: e.target.checked },
                    })
                  }
                  className="w-5 h-5 accent-sky-400 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between gap-4 py-1 cursor-pointer">
                <span className="text-sm text-slate-200">Sonido</span>
                <input
                  type="checkbox"
                  checked={activeSlot.settings.soundEnabled}
                  onChange={(e) =>
                    onUpdateSlot({
                      ...activeSlot,
                      settings: { ...activeSlot.settings, soundEnabled: e.target.checked },
                    })
                  }
                  className="w-5 h-5 accent-sky-400 cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* Match History */}
          <div className="border-t border-slate-800 pt-5">
            <div className="text-sm font-semibold text-white mb-3">
              Historial ({activeSlot.history.length})
            </div>
            {activeSlot.history.length === 0 ? (
              <div className="text-xs text-slate-400 py-5 text-center bg-slate-950/40 rounded-lg border border-slate-800">
                Aún no hay partidas guardadas en esta ranura.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Fecha</th>
                      <th className="py-2 pr-3 font-medium">Modo</th>
                      <th className="py-2 pr-3 font-medium">Fruta</th>
                      <th className="py-2 pr-3 font-medium">Ganador</th>
                      <th className="py-2 pr-3 font-medium text-right">Daño</th>
                      <th className="py-2 font-medium text-right">Beli</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {activeSlot.history.map((m) => (
                      <tr key={m.id} className="text-slate-300">
                        <td className="py-2 pr-3 font-mono-nums text-slate-400 whitespace-nowrap">
                          {m.date}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {m.mode === 'online' ? `Sala ${m.roomCode || ''} (${m.playerCount}J)` : `Práctica (${m.playerCount}J)`}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          {FRUITS[m.myFruit].name}
                        </td>
                        <td className="py-2 pr-3 font-semibold text-white whitespace-nowrap">
                          {m.winnerName}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono-nums whitespace-nowrap">
                          {m.myDamage}
                        </td>
                        <td className="py-2 text-right font-mono-nums text-amber-400 whitespace-nowrap">
                          +{m.beliEarned}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Backup / Reset */}
          <div className="border-t border-slate-800 pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExport}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-lg cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleFileChange}
                className="hidden"
              />

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-300 hover:text-white hover:bg-rose-600/80 border border-rose-500/40 rounded-lg cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reiniciar ranura
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-rose-300">¿Borrar?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetSlot(activeSlot.slotIndex);
                      setConfirmReset(false);
                      setStatusMsg('Ranura reiniciada.');
                    }}
                    className="px-3 py-1.5 text-xs font-bold bg-rose-500 hover:bg-rose-400 text-white rounded-md cursor-pointer"
                  >
                    Confirmar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-2.5 py-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>

            <div className="text-xs text-sky-300 min-h-[1rem]">{statusMsg || ''}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
