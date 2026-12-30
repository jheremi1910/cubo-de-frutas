import { useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Eye,
  Swords,
  Wind,
  ArrowUp,
  Zap,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { FRUITS } from '../game/fruits';
import { AbilitySlot, CombatAction, FighterHudState } from '../game/types';

interface TouchControlsProps {
  localFighter: FighterHudState;
  onJoystickMove: (x: number, y: number) => void;
  onCameraRotate: (deltaYaw: number, deltaPitch: number) => void;
  onCameraZoom: (deltaDist: number) => void;
  onCameraReset: () => void;
  onAction: (action: CombatAction, slot?: AbilitySlot) => void;
  onSkillHoldStart?: (slot: AbilitySlot) => void;
  onSkillHoldEnd?: (slot: AbilitySlot) => void;
  interruptToken?: number;
}

export function TouchControls({
  localFighter,
  onJoystickMove,
  onCameraRotate,
  onCameraZoom,
  onCameraReset,
  onAction,
  onSkillHoldStart,
  onSkillHoldEnd,
  interruptToken = 0,
}: TouchControlsProps) {
  const fruit = FRUITS[localFighter.fruitId];
  const stickBaseRef = useRef<HTMLDivElement | null>(null);
  const stickPointerId = useRef<number | null>(null);
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });

  // Camera drag & two-finger pinch tracking on the right half
  const camPointers = useRef<Map<number, { x: number; y: number }>>(new Map());
  const prevPinchDist = useRef<number | null>(null);

  // Hold-and-release state for fruit skill buttons ONLY (Z/X/C/V/F)
  const heldSkillPointers = useRef<Map<number, AbilitySlot>>(new Map());
  const [heldSkillSlots, setHeldSkillSlots] = useState<Partial<Record<AbilitySlot, boolean>>>({});
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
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
      else onActionRef.current('skill', slot);
    }
  }, [interruptToken]);

  const syncHeldSkills = () => {
    const next: Partial<Record<AbilitySlot, boolean>> = {};
    for (const s of heldSkillPointers.current.values()) next[s] = true;
    setHeldSkillSlots(next);
  };

  const handleSkillDown = (slot: AbilitySlot, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    heldSkillPointers.current.set(e.pointerId, slot);
    syncHeldSkills();
    onSkillHoldStart?.(slot);
  };

  const handleSkillUp = (slot: AbilitySlot, e: React.PointerEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    const held = heldSkillPointers.current.get(e.pointerId);
    if (!held) return;
    heldSkillPointers.current.delete(e.pointerId);
    syncHeldSkills();
    if (held === slot) {
      if (onSkillHoldEnd) onSkillHoldEnd(slot);
      else onAction('skill', slot);
    }
  };

  const handleSkillCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!heldSkillPointers.current.has(e.pointerId)) return;
    heldSkillPointers.current.delete(e.pointerId);
    syncHeldSkills();
  };

  const updateStick = (clientX: number, clientY: number) => {
    const base = stickBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.42;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setKnobOffset({ x: dx, y: dy });
    onJoystickMove(dx / maxR, dy / maxR);
  };

  const handleStickDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    stickPointerId.current = e.pointerId;
    updateStick(e.clientX, e.clientY);
  };

  const handleStickMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    e.stopPropagation();
    updateStick(e.clientX, e.clientY);
  };

  const handleStickUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickPointerId.current !== e.pointerId) return;
    stickPointerId.current = null;
    setKnobOffset({ x: 0, y: 0 });
    onJoystickMove(0, 0);
  };

  const handleCamDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse') return; // engine already handles mouse drag
    e.currentTarget.setPointerCapture(e.pointerId);
    camPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (camPointers.current.size === 2) {
      const pts = Array.from(camPointers.current.values());
      prevPinchDist.current = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    }
  };

  const handleCamMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const prev = camPointers.current.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    camPointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (camPointers.current.size === 2) {
      const pts = Array.from(camPointers.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      if (prevPinchDist.current !== null) {
        onCameraZoom((prevPinchDist.current - dist) * 0.08);
      }
      prevPinchDist.current = dist;
    } else {
      onCameraRotate(-dx * 0.0085, dy * 0.007);
    }
  };

  const handleCamUp = (e: React.PointerEvent<HTMLDivElement>) => {
    camPointers.current.delete(e.pointerId);
    if (camPointers.current.size < 2) {
      prevPinchDist.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Right-half invisible touch camera drag / pinch surface */}
      <div
        className="absolute right-0 top-16 bottom-56 w-1/2 pointer-events-auto"
        style={{ touchAction: 'none' }}
        onPointerDown={handleCamDown}
        onPointerMove={handleCamMove}
        onPointerUp={handleCamUp}
        onPointerCancel={handleCamUp}
      />

      {/* Camera Zoom & Reset Compact Controls (Right middle-top) */}
      <div className="absolute right-[max(0.75rem,env(safe-area-inset-right))] top-[max(5.5rem,calc(env(safe-area-inset-top)+4rem))] flex flex-col gap-1.5 pointer-events-auto">
        <button
          type="button"
          onClick={() => onCameraZoom(-2.5)}
          aria-label="Acercar cámara"
          className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-950/80 border border-slate-700 text-white active:bg-slate-700 cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onCameraZoom(2.5)}
          aria-label="Alejar cámara"
          className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-950/80 border border-slate-700 text-white active:bg-slate-700 cursor-pointer"
        >
          <ZoomOut className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onCameraReset}
          aria-label="Centrar cámara"
          className="w-10 h-10 flex items-center justify-center rounded-xl bg-slate-950/80 border border-slate-700 text-slate-200 active:bg-slate-700 cursor-pointer"
        >
          <Crosshair className="w-4 h-4" />
        </button>
      </div>

      {/* Left Virtual Joystick */}
      <div
        ref={stickBaseRef}
        onPointerDown={handleStickDown}
        onPointerMove={handleStickMove}
        onPointerUp={handleStickUp}
        onPointerCancel={handleStickUp}
        style={{ touchAction: 'none' }}
        className="absolute left-[max(1.25rem,env(safe-area-inset-left))] bottom-[max(1.5rem,env(safe-area-inset-bottom))] w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-slate-950/55 border-2 border-white/25 flex items-center justify-center pointer-events-auto"
      >
        <div
          className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/85 border-2 border-slate-900 shadow-lg pointer-events-none"
          style={{
            transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
          }}
        />
      </div>

      {/* Right Action Pad: Fruit Skills + Combat Buttons */}
      <div
        className="absolute right-[max(0.75rem,env(safe-area-inset-right))] bottom-[max(1rem,env(safe-area-inset-bottom))] flex flex-col items-end gap-1.5 sm:gap-2 pointer-events-auto"
        style={{ touchAction: 'none' }}
      >
        {/* Optional Lightning Orbs / Magma-Luz Mode Row */}
        {(localFighter.fruitId === 'relampago' ||
          localFighter.fruitId === 'magma' ||
          localFighter.fruitId === 'luz' ||
          localFighter.fruitId === 'arena') && (
          <div className="flex items-center gap-2">
            {localFighter.fruitId === 'relampago' && localFighter.lightningMaxOrbs !== undefined && (
              <div className="flex items-center gap-1.5 bg-slate-950/85 border border-yellow-400/60 px-2.5 py-1 rounded-xl">
                {Array.from({ length: localFighter.lightningMaxOrbs }).map((_, idx) => (
                  <span
                    key={idx}
                    className={`w-2.5 h-2.5 rounded-full border ${
                      idx < (localFighter.lightningOrbs ?? 0)
                        ? 'bg-yellow-300 border-white'
                        : 'bg-slate-900 border-slate-600'
                    }`}
                  />
                ))}
                <span className="text-[10px] font-mono-nums font-bold text-yellow-200 ml-0.5">
                  {localFighter.lightningOrbs ?? 0}/{localFighter.lightningMaxOrbs}
                </span>
              </div>
            )}
            {(localFighter.fruitId === 'magma' ||
              localFighter.fruitId === 'luz' ||
              localFighter.fruitId === 'arena') && (
              <button
                type="button"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onAction('toggle_awakening');
                }}
                className={`px-2.5 py-1 rounded-xl border text-[10px] font-bold cursor-pointer ${
                  localFighter.awakened
                    ? 'bg-amber-400 border-white text-slate-950'
                    : 'bg-slate-950/85 border-slate-600 text-slate-200'
                }`}
              >
                {localFighter.fruitId === 'magma' || localFighter.fruitId === 'arena'
                  ? localFighter.awakened
                    ? 'G · Despertado'
                    : 'G · Base'
                  : localFighter.awakened
                  ? 'G · Mejorado'
                  : 'G · Base'}
              </button>
            )}
          </div>
        )}

        {/* Row 1: Z / X / C Fruit Skills */}
        <div className="flex items-center gap-2">
          {(['Z', 'X', 'C'] as const).map((slot) => {
            const ab = fruit.abilities[slot];
            const cd = localFighter.cooldowns[slot];
            const ready = cd <= 0 && localFighter.energy >= ab.energyCost;
            const isHeld = Boolean(heldSkillSlots[slot]);
            return (
              <button
                key={slot}
                type="button"
                onPointerDown={(e) => handleSkillDown(slot, e)}
                onPointerUp={(e) => handleSkillUp(slot, e)}
                onPointerCancel={handleSkillCancel}
                aria-label={`${slot}: ${ab.name}`}
                className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border-2 flex flex-col items-center justify-center font-mono-nums transition-transform cursor-pointer ${
                  isHeld ? 'scale-90 ring-2 ring-white' : ''
                }`}
                style={{
                  backgroundColor: ready ? fruit.primaryColor : 'rgba(15, 23, 42, 0.85)',
                  borderColor: ready || isHeld ? '#ffffff' : 'rgba(100,116,139,0.5)',
                  color: ready ? '#0f172a' : '#94a3b8',
                }}
              >
                <span className="text-xs font-extrabold leading-none">
                  {cd > 0 ? cd.toFixed(1) : slot}
                </span>
                <span className="text-[9px] font-bold mt-0.5 truncate max-w-[42px] leading-none">
                  {ab.energyCost}E
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 2: V / B + Paso (10m) & Haki de Visión */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onAction('haki');
            }}
            aria-label="Haki de Visión"
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border-2 flex flex-col items-center justify-center font-mono-nums transition-transform active:scale-95 cursor-pointer ${
              localFighter.hakiActive
                ? 'bg-sky-500 border-white text-slate-950'
                : localFighter.hakiDodges > 0
                ? 'bg-slate-900/90 border-indigo-400 text-indigo-200'
                : 'bg-slate-950/85 border-slate-700 text-slate-500'
            }`}
          >
            <Eye className="w-4 h-4" />
            <span className="text-[9px] font-bold leading-none mt-0.5">
              {localFighter.hakiDodges}/{localFighter.hakiMaxDodges}
            </span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onAction('flash_step');
            }}
            aria-label="Paso Instantáneo"
            className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border-2 flex flex-col items-center justify-center font-mono-nums transition-transform active:scale-95 cursor-pointer ${
              localFighter.flashStepCooldown <= 0 && localFighter.energy >= 200
                ? 'bg-slate-900/90 border-cyan-400 text-cyan-200'
                : 'bg-slate-950/85 border-slate-700 text-slate-500'
            }`}
          >
            <Zap className="w-4 h-4" />
            <span className="text-[9px] font-bold leading-none mt-0.5">
              {localFighter.flashStepCooldown > 0
                ? `${Math.ceil(localFighter.flashStepCooldown)}s`
                : '10m'}
            </span>
          </button>

          {(['V', 'B'] as const).map((slot) => {
            const ab = fruit.abilities[slot];
            const cd = localFighter.cooldowns[slot];
            const isUlt = slot === 'V';
            const noOrbs = localFighter.fruitId === 'relampago' && slot === 'B' && (localFighter.lightningOrbs ?? 0) < 1;
            const ready = cd <= 0 && localFighter.energy >= ab.energyCost && !noOrbs;
            const isHeld = Boolean(heldSkillSlots[slot]);
            const label = slot === 'B' ? 'F' : slot;
            return (
              <button
                key={slot}
                type="button"
                onPointerDown={(e) => handleSkillDown(slot, e)}
                onPointerUp={(e) => handleSkillUp(slot, e)}
                onPointerCancel={handleSkillCancel}
                aria-label={`${label}: ${ab.name}`}
                className={`w-11 h-11 sm:w-12 sm:h-12 rounded-2xl border-2 flex flex-col items-center justify-center font-mono-nums transition-transform cursor-pointer ${
                  isHeld ? 'scale-90 ring-2 ring-white' : ''
                }`}
                style={{
                  backgroundColor: ready
                    ? isUlt
                      ? '#fbbf24'
                      : '#38bdf8'
                    : 'rgba(15, 23, 42, 0.85)',
                  borderColor: ready || isHeld ? '#ffffff' : 'rgba(100,116,139,0.5)',
                  color: ready ? '#0f172a' : '#94a3b8',
                }}
              >
                <span className="text-xs font-extrabold leading-none">
                  {cd > 0 ? cd.toFixed(1) : label}
                </span>
                <span className="text-[9px] font-bold mt-0.5 leading-none">
                  {isUlt ? 'ULT' : noOrbs ? '0⚡' : 'MOV'}
                </span>
              </button>
            );
          })}
        </div>

        {/* Row 3: Dash / Melee / Jump */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onAction('dash');
            }}
            aria-label="Dash"
            className={`w-13 h-13 rounded-2xl border flex flex-col items-center justify-center active:scale-95 cursor-pointer ${
              localFighter.dashCooldown <= 0 && localFighter.energy >= 200
                ? 'bg-slate-900/85 border-amber-400/70 text-amber-300'
                : 'bg-slate-950/80 border-slate-700 text-slate-500'
            }`}
          >
            <Wind className="w-5 h-5" />
            <span className="text-[9px] font-bold font-mono-nums">
              {localFighter.dashCooldown > 0 ? `${localFighter.dashCooldown.toFixed(1)}s` : 'Dash'}
            </span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onAction('melee');
            }}
            aria-label="Golpe"
            className="w-15 h-15 rounded-full bg-rose-500 border-2 border-white text-white flex flex-col items-center justify-center active:scale-95 shadow-lg cursor-pointer"
          >
            <Swords className="w-6 h-6" />
            <span className="text-[9px] font-bold">Golpe</span>
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onAction('jump');
            }}
            aria-label="Salto"
            className={`w-13 h-13 rounded-2xl border flex flex-col items-center justify-center active:scale-95 cursor-pointer ${
              localFighter.jumpReady
                ? 'bg-slate-900/85 border-emerald-400/70 text-emerald-300 active:bg-emerald-500 active:text-slate-950'
                : 'bg-slate-950/80 border-slate-700 text-slate-500'
            }`}
          >
            <ArrowUp className="w-4 h-4" />
            <span className="text-[9px] font-bold font-mono-nums leading-none mt-0.5">
              {localFighter.jumpCooldown > 0
                ? '...'
                : `${localFighter.jumpsRemaining}/${localFighter.maxJumps}`}
            </span>
            <span className="text-[8px] font-semibold leading-none opacity-85">Salto</span>
          </button>
        </div>
      </div>
    </div>
  );
}
