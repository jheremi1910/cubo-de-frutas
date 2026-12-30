import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Crosshair, Eye, Pause, RotateCcw, Smartphone, Volume2, VolumeX, Wind, Zap, ZoomIn, ZoomOut } from 'lucide-react';
import { FRUITS } from '../game/fruits';
import { ABILITY_SLOTS, AbilitySlot, CombatAction, HudSnapshot } from '../game/types';

interface MatchHudProps {
  hud: HudSnapshot;
  roomCode: string | null;
  balancedMode: boolean;
  devPractice?: boolean;
  soundEnabled: boolean;
  showTouchControls: boolean;
  onToggleTouchControls: () => void;
  onToggleSound: () => void;
  onPause: () => void;
  onZoom: (delta: number) => void;
  onResetCamera: () => void;
  onTriggerSkill: (slot: AbilitySlot) => void;
  onSkillHoldStart?: (slot: AbilitySlot) => void;
  onSkillHoldEnd?: (slot: AbilitySlot) => void;
  onAction: (action: CombatAction, slot?: AbilitySlot) => void;
  onResetDummyStats?: () => void;
  interruptToken?: number;
}

const SLOT_COLORS = ['#38bdf8', '#f43f5e', '#4ade80', '#facc15'];
const fmtNum = (n: number) => Math.round(n).toLocaleString('es-ES');

export function MatchHud({
  hud,
  roomCode,
  balancedMode,
  devPractice = false,
  soundEnabled,
  showTouchControls,
  onToggleTouchControls,
  onToggleSound,
  onPause,
  onZoom,
  onResetCamera,
  onTriggerSkill,
  onSkillHoldStart,
  onSkillHoldEnd,
  onAction,
  onResetDummyStats,
  interruptToken = 0,
}: MatchHudProps) {
  const minutes = Math.floor(hud.timerSec / 60);
  const seconds = hud.timerSec % 60;
  const local = hud.localFighter;
  const localFruit = local ? FRUITS[local.fruitId] : null;
  const heldSkillPointers = useRef<Map<number, AbilitySlot>>(new Map());
  const [heldSkillSlots, setHeldSkillSlots] = useState<Partial<Record<AbilitySlot, boolean>>>({});
  const onTriggerSkillRef = useRef(onTriggerSkill);
  onTriggerSkillRef.current = onTriggerSkill;
  const onSkillHoldEndRef = useRef(onSkillHoldEnd);
  onSkillHoldEndRef.current = onSkillHoldEnd;
  const lastInterruptRef = useRef(interruptToken);

  useEffect(() => {
    if (interruptToken === lastInterruptRef.current) return;
    lastInterruptRef.current = interruptToken;
    if (heldSkillPointers.current.size === 0) return;
    const slots = new Set(heldSkillPointers.current.values());
    heldSkillPointers.current.clear();
    setHeldSkillSlots({});
    for (const slot of slots) {
      if (onSkillHoldEndRef.current) onSkillHoldEndRef.current(slot);
      else onTriggerSkillRef.current(slot);
    }
  }, [interruptToken]);

  const syncHeldSlots = () => {
    const next: Partial<Record<AbilitySlot, boolean>> = {};
    for (const s of heldSkillPointers.current.values()) next[s] = true;
    setHeldSkillSlots(next);
  };

  const handleSkillPointerDown = (slot: AbilitySlot, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    heldSkillPointers.current.set(e.pointerId, slot);
    syncHeldSlots();
    onSkillHoldStart?.(slot);
  };

  const handleSkillPointerUp = (slot: AbilitySlot, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const held = heldSkillPointers.current.get(e.pointerId);
    if (!held) return;
    heldSkillPointers.current.delete(e.pointerId);
    syncHeldSlots();
    if (held === slot) {
      if (onSkillHoldEnd) onSkillHoldEnd(slot);
      else onTriggerSkill(slot);
    }
  };

  const handleSkillPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!heldSkillPointers.current.has(e.pointerId)) return;
    heldSkillPointers.current.delete(e.pointerId);
    syncHeldSlots();
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between pt-[max(0.75rem,env(safe-area-inset-top))] pr-[max(0.75rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] sm:p-4">
      {/* Fixed Center Manual Aim Crosshair */}
      <div
        aria-hidden="true"
        className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-20"
      >
        <div className="relative w-8 h-8">
          <div
            className="absolute left-1/2 top-0 -translate-x-1/2 w-[2px] h-2.5 rounded-full"
            style={{
              backgroundColor: hud.crosshairOnTarget ? '#fb7185' : '#ffffff',
              boxShadow: '0 0 0 1px rgba(15,23,42,0.85)',
            }}
          />
          <div
            className="absolute left-1/2 bottom-0 -translate-x-1/2 w-[2px] h-2.5 rounded-full"
            style={{
              backgroundColor: hud.crosshairOnTarget ? '#fb7185' : '#ffffff',
              boxShadow: '0 0 0 1px rgba(15,23,42,0.85)',
            }}
          />
          <div
            className="absolute top-1/2 left-0 -translate-y-1/2 h-[2px] w-2.5 rounded-full"
            style={{
              backgroundColor: hud.crosshairOnTarget ? '#fb7185' : '#ffffff',
              boxShadow: '0 0 0 1px rgba(15,23,42,0.85)',
            }}
          />
          <div
            className="absolute top-1/2 right-0 -translate-y-1/2 h-[2px] w-2.5 rounded-full"
            style={{
              backgroundColor: hud.crosshairOnTarget ? '#fb7185' : '#ffffff',
              boxShadow: '0 0 0 1px rgba(15,23,42,0.85)',
            }}
          />
          <div
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 rounded-full"
            style={{
              backgroundColor: hud.crosshairOnTarget ? '#f43f5e' : '#fef08a',
              boxShadow: '0 0 0 1.5px rgba(15,23,42,0.9)',
            }}
          />
        </div>
        {local && local.chargingLabel && (local.chargeRatio ?? 0) > 0 && (
          <div className="mt-2 w-28 -ml-10 bg-slate-950/90 border border-amber-300/70 rounded-full p-0.5">
            <div
              className="h-1.5 rounded-full bg-amber-300 transition-[width] duration-75"
              style={{ width: `${Math.round((local.chargeRatio ?? 0) * 100)}%` }}
            />
            <div className="text-[9px] text-amber-200 font-bold text-center whitespace-nowrap mt-0.5 drop-shadow">
              {local.chargingLabel}
            </div>
          </div>
        )}
      </div>

      {/* Top Strip: 4-player compact scoreboard + center timer + utility icons */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap gap-2 max-w-[44%]">
          {hud.fighters.map((f) => {
            const pct = Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100));
            const fr = FRUITS[f.fruitId];
            return (
              <div
                key={f.id}
                className={`w-[114px] sm:w-[152px] px-2 sm:px-2.5 py-1.5 rounded-lg border ${
                  f.alive
                    ? f.isLocal
                      ? 'bg-slate-950/90 border-sky-400/90'
                      : 'bg-slate-950/80 border-slate-700'
                    : 'bg-slate-950/50 border-slate-800 opacity-55'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px]">
                  <span
                    className="font-semibold truncate"
                    style={{ color: f.alive ? SLOT_COLORS[f.slot % 4] : '#64748b' }}
                  >
                    {f.name}
                  </span>
                  <span className="font-mono-nums text-[10px] text-slate-300 shrink-0">
                    {f.isDummy ? 'INMORTAL' : f.alive ? fmtNum(f.hp) : 'KO'}
                  </span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-sm overflow-hidden mt-1">
                  <div
                    className="h-full transition-[width] duration-100"
                    style={{ width: `${pct}%`, backgroundColor: fr.primaryColor }}
                  />
                </div>
                {f.isLocal && f.alive && (
                  <>
                    <div className="h-1 bg-slate-800 rounded-sm overflow-hidden mt-1">
                      <div
                        className="h-full bg-sky-400 transition-[width] duration-75"
                        style={{
                          width: `${Math.max(0, Math.min(100, (f.energy / f.maxEnergy) * 100))}%`,
                        }}
                      />
                    </div>
                    {showTouchControls && (
                      <div className="flex items-center justify-between text-[9px] font-mono-nums text-sky-300 mt-0.5">
                        <span>EN {fmtNum(f.energy)}</span>
                        <span>Saltos {f.jumpsRemaining}/{f.maxJumps}</span>
                      </div>
                    )}
                  </>
                )}
              </div>
            );
          })}
        </div>

        {/* Center Timer & Mode */}
        <div className="flex flex-col items-center shrink-0">
          <div className="bg-slate-950/90 border border-slate-700 px-3.5 py-1 rounded-lg font-mono-nums text-lg sm:text-xl font-bold text-white">
            {minutes}:{seconds.toString().padStart(2, '0')}
          </div>
          <div className="text-[11px] text-white font-medium mt-0.5 drop-shadow">
            {roomCode
              ? `Sala ${roomCode} · ${hud.aliveCount} vivos`
              : devPractice
              ? 'DEV · Maniquí inmortal'
              : `${balancedMode ? 'Equilibrado' : 'Progresión'} · ${hud.aliveCount} vivos`}
          </div>
        </div>

        {/* Right Compact Controls */}
        <div className="flex items-center gap-1.5 pointer-events-auto shrink-0">
          <button
            type="button"
            onClick={onToggleTouchControls}
            aria-label="Controles táctiles"
            title="Controles táctiles"
            className={`p-2 rounded-lg border transition-colors cursor-pointer ${
              showTouchControls
                ? 'bg-sky-500 border-sky-300 text-slate-950'
                : 'bg-slate-950/85 border-slate-700 text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Smartphone className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            aria-label="Sonido"
            className="p-2 bg-slate-950/85 hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 cursor-pointer"
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onPause}
            aria-label="Menú o pausa"
            className="p-2 bg-slate-950/85 hover:bg-slate-800 border border-slate-700 rounded-lg text-slate-200 cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Developer Practice: Immortal Dummy Damage Comparison Panel */}
      {devPractice && hud.dummyReport && (
        <div
          className={`fixed right-3 ${
            showTouchControls ? 'top-56' : 'top-16'
          } z-20 w-[235px] sm:w-[270px] bg-slate-950/90 border border-emerald-500/45 rounded-xl p-2.5 pointer-events-auto shadow-xl`}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-800">
            <span className="text-[11px] font-bold text-emerald-300">Comparativa de daño</span>
            {onResetDummyStats && (
              <button
                type="button"
                onClick={onResetDummyStats}
                className="flex items-center gap-1 text-[10px] text-slate-300 hover:text-white px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
                title="Reiniciar tabla de daño"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                Reiniciar
              </button>
            )}
          </div>

          <div className="flex items-baseline justify-between gap-2 py-1.5 border-b border-slate-800/80">
            <div className="min-w-0">
              <div className="text-[10px] text-slate-400">Último golpe</div>
              <div className="text-[10px] text-slate-200 truncate">
                {hud.dummyReport.lastHitLabel || 'Golpea al maniquí'}
              </div>
            </div>
            <div
              className="font-mono-nums text-lg font-extrabold shrink-0"
              style={{
                color: hud.dummyReport.lastHitFruit
                  ? FRUITS[hud.dummyReport.lastHitFruit].primaryColor
                  : '#94a3b8',
              }}
            >
              {hud.dummyReport.lastHitDamage > 0 ? fmtNum(hud.dummyReport.lastHitDamage) : '—'}
            </div>
          </div>

          {hud.dummyReport.entries.length === 0 ? (
            <div className="text-[10px] text-slate-400 pt-2 pb-0.5 text-center">
              Cambia de fruta en Pausa → Frutas para comparar.
            </div>
          ) : (
            <div className="mt-1.5 flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5">
              <div className="grid grid-cols-[1fr_auto_auto_auto] gap-2 text-[9px] text-slate-400 font-medium px-1">
                <span>Fruta</span>
                <span className="text-right">Máx</span>
                <span className="text-right">Total</span>
                <span className="text-right">DPS</span>
              </div>
              {hud.dummyReport.entries.map((entry) => {
                const fr = FRUITS[entry.fruitId];
                const isCurrent = local?.fruitId === entry.fruitId;
                return (
                  <div
                    key={entry.fruitId}
                    className={`grid grid-cols-[1fr_auto_auto_auto] gap-2 items-center text-[10px] px-1.5 py-1 rounded ${
                      isCurrent ? 'bg-slate-800/90 border border-slate-600/80' : 'bg-slate-900/50'
                    }`}
                  >
                    <span className="flex items-center gap-1.5 font-semibold truncate text-white">
                      <span
                        className="w-2 h-2 rounded-sm shrink-0"
                        style={{ backgroundColor: fr.primaryColor }}
                      />
                      <span className="truncate">{fr.name}</span>
                    </span>
                    <span className="font-mono-nums text-amber-300 text-right">
                      {fmtNum(entry.maxHit)}
                    </span>
                    <span className="font-mono-nums text-white font-bold text-right">
                      {fmtNum(entry.total)}
                    </span>
                    <span className="font-mono-nums text-sky-300 text-right">
                      {fmtNum(entry.dps)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3D Projected Overhead Nameplates for other fighters */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        {hud.fighters
          .filter((f) => f.alive && !f.isLocal && f.onScreen && f.screenX !== undefined && f.screenY !== undefined)
          .map((f) => {
            const pct = Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100));
            return (
              <div
                key={`np_${f.id}`}
                className="absolute -translate-x-1/2 -translate-y-full text-center"
                style={{ left: `${f.screenX}%`, top: `${f.screenY}%` }}
              >
                <div
                  className="text-[11px] font-bold whitespace-nowrap drop-shadow"
                  style={{
                    color: local?.hakiActive ? '#fde047' : SLOT_COLORS[f.slot % 4],
                    textShadow: '0 1px 4px rgba(0,0,0,0.9)',
                  }}
                >
                  {f.name}
                  {local?.hakiActive && f.distanceM !== undefined ? ` · ${f.distanceM}m` : ''}
                </div>
                <div
                  className={`w-16 h-1.5 bg-slate-950/90 border rounded-sm overflow-hidden mx-auto ${
                    local?.hakiActive ? 'border-amber-300' : 'border-slate-700'
                  }`}
                >
                  <div
                    className="h-full"
                    style={{ width: `${pct}%`, backgroundColor: FRUITS[f.fruitId].primaryColor }}
                  />
                </div>
              </div>
            );
          })}
      </div>

      {/* Floating Damage Numbers */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        {hud.floatingTexts.map((ft) => (
          <div
            key={ft.id}
            className="absolute -translate-x-1/2 -translate-y-1/2 text-center font-display font-extrabold whitespace-nowrap"
            style={{
              left: `${ft.x}%`,
              top: `${ft.y}%`,
              color: ft.color,
              opacity: ft.opacity,
              transform: `translate(-50%, -50%) scale(${ft.scale})`,
              textShadow: '0 2px 6px rgba(0,0,0,0.85)',
            }}
          >
            <div className="text-xl font-mono-nums">{ft.text}</div>
            {ft.subText && (
              <div className="text-[10px] font-sans font-bold text-white/95 -mt-1">
                {ft.subText}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Center Announcement */}
      {hud.announcement && (
        <div className="fixed inset-x-0 top-1/4 flex justify-center pointer-events-none">
          <div
            className="font-display text-3xl sm:text-5xl font-extrabold text-amber-300 tracking-tight text-center px-6"
            style={{ textShadow: '0 4px 18px rgba(0,0,0,0.85)' }}
          >
            {hud.announcement}
          </div>
        </div>
      )}

      {/* Desktop Bottom Bar (hidden when full TouchControls pad is visible) */}
      {!showTouchControls && local && localFruit && (
        <div className="flex flex-wrap items-end justify-between gap-3 pointer-events-auto">
          {/* Local Player HP + Energy + Condition Charge */}
          <div className="bg-slate-950/88 border border-slate-700 px-3.5 py-2.5 rounded-xl min-w-[252px]">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-display font-bold text-sm text-white">
                {local.name}{' '}
                <span style={{ color: localFruit.primaryColor }}>· {localFruit.name}</span>
              </span>
              <span className="font-mono-nums text-xs text-emerald-300">
                {fmtNum(local.hp)} / {fmtNum(local.maxHp)}
              </span>
            </div>
            <div className="h-2.5 bg-slate-800 rounded-sm overflow-hidden mt-1.5">
              <div
                className="h-full bg-emerald-500 transition-[width] duration-100"
                style={{ width: `${Math.max(0, Math.min(100, (local.hp / local.maxHp) * 100))}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[10px] font-mono-nums text-sky-300 mt-1.5">
              <span>Energía</span>
              <span>
                {fmtNum(local.energy)} / {fmtNum(local.maxEnergy)}
              </span>
            </div>
            <div className="h-1.5 bg-slate-800 rounded-sm overflow-hidden mt-0.5">
              <div
                className="h-full bg-sky-400 transition-[width] duration-75"
                style={{
                  width: `${Math.max(0, Math.min(100, (local.energy / local.maxEnergy) * 100))}%`,
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-2 text-[11px] mt-1 min-h-[1rem]">
              <span className={`${local.isWet ? 'text-sky-300' : 'text-amber-300'} font-medium`}>
                {local.conditionChargeLabel || local.activeStatus || (local.isBlocking ? 'Bloqueando' : '')}
              </span>
              {local.comboCount >= 2 && (
                <span className="font-mono-nums text-sky-300 font-bold">
                  {local.comboCount} golpes · DR {local.comboDrPct}%
                </span>
              )}
            </div>
            {local.fruitId === 'relampago' && local.lightningMaxOrbs !== undefined && (
              <div className="flex items-center gap-1.5 mt-1.5">
                <span className="text-[10px] font-bold text-yellow-300">Orbes</span>
                <div className="flex items-center gap-1">
                  {Array.from({ length: local.lightningMaxOrbs }).map((_, idx) => {
                    const active = idx < (local.lightningOrbs ?? 0);
                    return (
                      <span
                        key={idx}
                        className={`w-3 h-3 rounded-full border transition-colors ${
                          active
                            ? 'bg-yellow-300 border-white shadow-[0_0_6px_rgba(253,224,71,0.9)]'
                            : 'bg-slate-900 border-slate-600'
                        }`}
                      />
                    );
                  })}
                </div>
                <span className="text-[10px] font-mono-nums text-slate-300 ml-auto">
                  {local.lightningOrbs ?? 0}/{local.lightningMaxOrbs}
                </span>
              </div>
            )}
          </div>

          {/* Center Skill Dock + Jump & Dash Buttons */}
          <div className="flex flex-col items-center gap-1">
            <div className="flex items-center gap-1.5 bg-slate-950/88 border border-slate-700 px-2 py-2 rounded-xl">
              {ABILITY_SLOTS.map((slot, idx) => {
                const ab = localFruit.abilities[slot];
                const cd = local.cooldowns[slot];
                const ready = cd <= 0 && local.energy >= ab.energyCost;
                const isUlt = slot === 'V';
                const isMove = slot === 'B';
                const isHeld = Boolean(heldSkillSlots[slot]);
                const noOrbs = local.fruitId === 'relampago' && isMove && (local.lightningOrbs ?? 0) < 1;
                const canUse = ready && !noOrbs;
                const keyBadge = isMove ? 'F·B' : `${slot}·${idx + 1}`;
                return (
                  <button
                    key={slot}
                    type="button"
                    onPointerDown={(e) => handleSkillPointerDown(slot, e)}
                    onPointerUp={(e) => handleSkillPointerUp(slot, e)}
                    onPointerCancel={handleSkillPointerCancel}
                    title={`${keyBadge}: ${ab.name} — Se activa al soltar · ${ab.conditionText}`}
                    className={`min-w-[66px] max-w-[88px] px-2 py-1.5 rounded-lg border text-left transition-all cursor-pointer ${
                      isHeld ? 'scale-95 ring-2 ring-white ' : ''
                    }${
                      canUse
                        ? isUlt
                          ? 'bg-slate-800 border-amber-400 text-white hover:border-amber-200'
                          : isMove
                          ? 'bg-slate-800 border-sky-400/80 text-white hover:border-sky-200'
                          : 'bg-slate-800 border-slate-500 text-white hover:border-white'
                        : 'bg-slate-900 border-slate-800 text-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono-nums gap-1">
                      <span
                        className="font-bold"
                        style={{ color: canUse ? (isUlt ? '#fbbf24' : localFruit.primaryColor) : '#64748b' }}
                      >
                        {keyBadge}
                      </span>
                      <span>{cd > 0 ? `${cd.toFixed(1)}s` : noOrbs ? '0⚡' : `${ab.energyCost}E`}</span>
                    </div>
                    <div className="text-[11px] font-semibold truncate mt-0.5">{ab.name}</div>
                  </button>
                );
              })}

              <div className="w-px h-9 bg-slate-700/80 mx-0.5" />

              {/* Desktop Salto Button */}
              <button
                type="button"
                onClick={() => onAction('jump')}
                title="Espacio: Salto (200E, máx. 6 saltos, recarga al terminar de subir)"
                className={`min-w-[60px] px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  local.jumpReady
                    ? 'bg-slate-800 border-emerald-400 text-emerald-200 hover:border-emerald-200'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono-nums gap-1">
                  <ArrowUp className="w-3 h-3" />
                  <span>
                    {local.jumpCooldown > 0
                      ? 'SUBE'
                      : `${local.jumpsRemaining}/${local.maxJumps}`}
                  </span>
                </div>
                <div className="text-[11px] font-semibold leading-tight mt-0.5">Salto</div>
              </button>

              {/* Desktop Dash Button */}
              <button
                type="button"
                onClick={() => onAction('dash')}
                title="Q: Dash (200E, enfriamiento 0.2s)"
                className={`min-w-[56px] px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  local.dashCooldown <= 0 && local.energy >= 200
                    ? 'bg-slate-800 border-amber-400 text-amber-200 hover:border-amber-200'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono-nums gap-1">
                  <Wind className="w-3 h-3" />
                  <span>{local.dashCooldown > 0 ? `${local.dashCooldown.toFixed(1)}s` : 'Q'}</span>
                </div>
                <div className="text-[11px] font-semibold leading-tight mt-0.5">Dash</div>
              </button>

              {/* Desktop Flash Step (Paso 10m) Button */}
              <button
                type="button"
                onClick={() => onAction('flash_step')}
                title="R: Paso Instantáneo (10m, 200E, enfriamiento 12s)"
                className={`min-w-[60px] px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  local.flashStepCooldown <= 0 && local.energy >= 200
                    ? 'bg-slate-800 border-cyan-400 text-cyan-200 hover:border-cyan-200'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono-nums gap-1">
                  <Zap className="w-3 h-3" />
                  <span>
                    {local.flashStepCooldown > 0 ? `${Math.ceil(local.flashStepCooldown)}s` : 'R'}
                  </span>
                </div>
                <div className="text-[11px] font-semibold leading-tight mt-0.5">Paso</div>
              </button>

              {/* Desktop Haki de Visión Button */}
              <button
                type="button"
                onClick={() => onAction('haki')}
                title="E: Haki de Visión (esquiva ataques no definitivos)"
                className={`min-w-[60px] px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                  local.hakiActive
                    ? 'bg-sky-500/25 border-sky-300 text-sky-200'
                    : local.hakiDodges > 0
                    ? 'bg-slate-800 border-indigo-400/80 text-indigo-200 hover:border-sky-300'
                    : 'bg-slate-900 border-slate-800 text-slate-500'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] font-mono-nums gap-1">
                  <Eye className="w-3 h-3" />
                  <span>{local.hakiDodges}/{local.hakiMaxDodges}</span>
                </div>
                <div className="text-[11px] font-semibold leading-tight mt-0.5">
                  {local.hakiActive ? 'Haki ON' : 'Haki E'}
                </div>
              </button>

              {/* Awakening / Improved Flight Mode Toggle (G) for Magma, Luz & Arena */}
              {(local.fruitId === 'magma' || local.fruitId === 'luz' || local.fruitId === 'arena') && (
                <button
                  type="button"
                  onClick={() => onAction('toggle_awakening')}
                  title={
                    local.fruitId === 'magma'
                      ? 'G: Alternar Piso de Magma (Base) o Montura Aérea con hiper-armadura (Despertado)'
                      : local.fruitId === 'arena'
                      ? 'G: Alternar Sand Flight (Base) o Tornado Flight (Despertado)'
                      : 'G: Alternar Vuelo giro limitado (Base) o Vuelo ágil (Mejorado)'
                  }
                  className={`min-w-[66px] px-2 py-1.5 rounded-lg border text-left transition-colors cursor-pointer ${
                    local.awakened
                      ? 'bg-amber-500/25 border-amber-300 text-amber-200'
                      : 'bg-slate-800 border-slate-500 text-slate-200 hover:border-amber-300'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono-nums gap-1">
                    <span className="font-bold">G</span>
                    <span>{local.awakened ? 'ON' : 'OFF'}</span>
                  </div>
                  <div className="text-[11px] font-semibold leading-tight mt-0.5 truncate">
                    {local.fruitId === 'magma' || local.fruitId === 'arena'
                      ? local.awakened
                        ? 'Despert.'
                        : 'Base'
                      : local.awakened
                      ? 'Mejorado'
                      : 'Base'}
                  </div>
                </button>
              )}
            </div>
            <div className="text-[11px] text-white/90 font-medium drop-shadow text-center">
              WASD mover · Espacio salto ({local.jumpsRemaining}/{local.maxJumps}) · Q dash · R paso 10m · E haki ({local.hakiDodges}/{local.hakiMaxDodges}) · Clic/J M1 · Z/X/C/V/F poderes
              {(local.fruitId === 'magma' || local.fruitId === 'luz' || local.fruitId === 'arena') ? ' · G modo' : ''}
            </div>
          </div>

          {/* Right Camera Zoom Controls */}
          <div className="flex items-center gap-1.5 bg-slate-950/88 border border-slate-700 p-1.5 rounded-xl">
            <button
              type="button"
              onClick={() => onZoom(-2.5)}
              aria-label="Acercar cámara"
              className="p-2 text-slate-200 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <span className="font-mono-nums text-xs text-slate-300 px-1">
              {Math.round(hud.cameraDistance)}m
            </span>
            <button
              type="button"
              onClick={() => onZoom(2.5)}
              aria-label="Alejar cámara"
              className="p-2 text-slate-200 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onResetCamera}
              aria-label="Centrar cámara"
              className="p-2 text-sky-300 hover:bg-slate-800 rounded-lg cursor-pointer"
            >
              <Crosshair className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
