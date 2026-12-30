import { useState } from 'react';
import { Flame, Shield, Snowflake, Sparkles, Sun, Wind, X, Zap } from 'lucide-react';
import { FRUIT_ORDER, FRUITS } from '../game/fruits';
import { masteryXpForNext } from '../game/storage';
import { ABILITY_SLOTS, FruitId, SaveSlotData } from '../game/types';

interface FruitModalProps {
  save: SaveSlotData;
  onSelectFruit: (fruitId: FruitId) => void;
  onTrainMastery: (fruitId: FruitId) => { ok: boolean; message: string };
  onClose: () => void;
}

export function FruitIcon({ id, className = 'w-5 h-5' }: { id: FruitId; className?: string }) {
  switch (id) {
    case 'llama':
      return <Flame className={className} />;
    case 'hielo':
      return <Snowflake className={className} />;
    case 'relampago':
      return <Zap className={className} />;
    case 'buda':
      return <Shield className={className} />;
    case 'magma':
      return <Sparkles className={className} />;
    case 'luz':
      return <Sun className={className} />;
    case 'arena':
      return <Wind className={className} />;
  }
}

export function FruitModal({
  save,
  onSelectFruit,
  onTrainMastery,
  onClose,
}: FruitModalProps) {
  const [inspectedId, setInspectedId] = useState<FruitId>(save.selectedFruit);
  const [feedback, setFeedback] = useState<string | null>(null);

  const inspected = FRUITS[inspectedId];
  const totalBudget =
    inspected.stats.attack +
    inspected.stats.defense +
    inspected.stats.speed +
    inspected.stats.control;
  const mastery = save.mastery[inspectedId];
  const nextMx = masteryXpForNext(mastery.level);

  const handleEquip = (fruitId: FruitId) => {
    setInspectedId(fruitId);
    onSelectFruit(fruitId);
    setFeedback(`Fruta equipada: ${FRUITS[fruitId].name}.`);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4">
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-800">
          <div>
            <h2 className="font-display text-2xl font-bold text-white tracking-tight">
              Frutas, Habilidades y Condiciones
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Todas desbloqueadas y balanceadas a 100 pts · Beli:{' '}
              <span className="font-mono-nums text-amber-400 font-semibold">{save.beli}</span>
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

        {/* Body */}
        <div className="flex-1 overflow-y-auto arena-scroll p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Fruit Grid */}
          <div className="lg:col-span-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-3 content-start">
            {FRUIT_ORDER.map((id) => {
              const f = FRUITS[id];
              const equipped = save.selectedFruit === id;
              const active = inspectedId === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleEquip(id)}
                  className={`text-left p-3.5 rounded-xl border transition-all cursor-pointer flex flex-col gap-2 ${
                    active
                      ? 'bg-slate-800 border-white/70 shadow-lg'
                      : 'bg-slate-800/50 border-slate-700/80 hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-950"
                      style={{ backgroundColor: f.primaryColor }}
                    >
                      <FruitIcon id={id} className="w-5 h-5" />
                    </div>
                    <span className="text-[11px] font-mono-nums text-slate-400">
                      Nv.{save.mastery[id]?.level ?? 1}
                    </span>
                  </div>

                  <div>
                    <div className="font-display font-bold text-base text-white leading-tight">
                      {f.name}
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {f.element} · {equipped ? 'Equipada' : 'Elegir'}
                    </div>
                  </div>
                </button>
              );
            })}

            <div className="col-span-2 sm:col-span-3 lg:col-span-2 pt-3 mt-1 border-t border-slate-800 text-xs text-slate-400 leading-relaxed">
              <div className="text-slate-200 font-semibold mb-1">
                Ciclo Elemental (±12%)
              </div>
              <div>
                Llama &gt; Hielo &gt; Magma &gt; Relámpago &gt; Luz &gt; Llama · Buda es neutral.
              </div>
              <div className="mt-1">
                Reducción por combo (DR): 1.º 100% · 2.º 88% · 3.º 76% · 4.º+ 65%.
              </div>
            </div>
          </div>

          {/* Inspector Panel */}
          <div className="lg:col-span-7 bg-slate-950/60 border border-slate-800 rounded-xl p-5 flex flex-col gap-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs text-slate-400">
                  {inspected.element} · {inspected.archetype} · Presupuesto {totalBudget} pts
                </div>
                <h3
                  className="font-display text-3xl font-extrabold mt-0.5"
                  style={{ color: inspected.primaryColor }}
                >
                  {inspected.name}
                </h3>
                <p className="text-sm text-slate-300 mt-1">{inspected.summary}</p>
              </div>
              <div className="text-right shrink-0">
                <div className="text-xs text-slate-400">Maestría</div>
                <div className="font-mono-nums text-lg font-bold text-white">
                  Nv. {mastery.level}
                </div>
                <div className="text-[11px] text-slate-400 font-mono-nums">
                  {mastery.xp}/{nextMx} XP
                </div>
              </div>
            </div>

            {/* Passive Condition Highlight */}
            <div className="bg-slate-900/90 border border-slate-700/80 rounded-lg px-4 py-3">
              <div className="text-xs font-semibold" style={{ color: inspected.primaryColor }}>
                Condición Pasiva · {inspected.passiveName}
              </div>
              <div className="text-xs text-slate-200 mt-1 leading-relaxed">
                {inspected.passiveCondition}
              </div>
            </div>

            {/* 100-Point Budget Bars */}
            <div className="grid grid-cols-2 gap-x-5 gap-y-2.5">
              {[
                { label: 'Ataque', value: inspected.stats.attack, color: '#f97316' },
                { label: 'Defensa', value: inspected.stats.defense, color: '#38bdf8' },
                { label: 'Velocidad', value: inspected.stats.speed, color: '#eab308' },
                { label: 'Control', value: inspected.stats.control, color: '#a78bfa' },
              ].map((st) => (
                <div key={st.label}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">{st.label}</span>
                    <span className="font-mono-nums text-white font-semibold">{st.value}</span>
                  </div>
                  <div className="h-2 bg-slate-800 rounded-sm overflow-hidden">
                    <div
                      className="h-full rounded-sm transition-all duration-200"
                      style={{
                        width: `${Math.min(100, (st.value / 40) * 100)}%`,
                        backgroundColor: st.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Abilities + Specific Conditions */}
            <div className="flex flex-col gap-2 border-t border-slate-800 pt-3">
              {ABILITY_SLOTS.map((slot) => {
                const ab = inspected.abilities[slot];
                const roleLabel =
                  slot === 'V' ? ' · Definitiva' : slot === 'B' ? ' · Movilidad' : '';
                return (
                  <div
                    key={slot}
                    className="flex items-start justify-between gap-3 py-2 border-b border-slate-800/70 last:border-b-0"
                  >
                    <div>
                      <div className="text-sm font-semibold text-white">
                        <span className="font-mono-nums text-slate-400 mr-2">{slot}</span>
                        {ab.name}
                        {roleLabel && (
                          <span className="text-[11px] font-normal text-amber-300/90">
                            {roleLabel}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-300 mt-0.5">{ab.description}</div>
                      <div className="text-[11px] text-amber-300/90 mt-0.5">
                        {ab.conditionText}
                      </div>
                    </div>
                    <div className="text-right text-[11px] font-mono-nums text-slate-300 shrink-0">
                      <div className="text-amber-300">
                        {ab.damage > 0 ? `${ab.damage} daño` : 'Movilidad'}
                      </div>
                      <div className="text-slate-400">
                        {ab.energyCost} EN · {ab.cooldown.toFixed(1)}s
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Actions */}
            <div className="mt-auto pt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-sky-300 min-h-[1rem]">{feedback || ''}</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const res = onTrainMastery(inspectedId);
                    setFeedback(res.message);
                  }}
                  className="px-4 py-2 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-amber-300 border border-amber-500/40 rounded-lg cursor-pointer font-mono-nums"
                >
                  Entrenar +75 XP (120 Beli)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleEquip(inspectedId);
                    onClose();
                  }}
                  className="px-5 py-2 text-sm font-bold text-slate-950 rounded-lg cursor-pointer"
                  style={{ backgroundColor: inspected.primaryColor }}
                >
                  Equipar {inspected.name}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
