import { useEffect, useRef, useState } from 'react';
import { Home, Play, RotateCcw, Save, Sparkles, Trophy, Users } from 'lucide-react';
import { FruitModal } from './components/FruitModal';
import { LobbyOverlay } from './components/LobbyOverlay';
import { MainMenuOverlay } from './components/MainMenuOverlay';
import { MatchHud } from './components/MatchHud';
import { SaveModal } from './components/SaveModal';
import { TouchControls } from './components/TouchControls';
import { soundEngine } from './game/audio';
import { ArenaGameEngine } from './game/engine';
import { FRUITS } from './game/fruits';
import type { MapId } from './game/maps';
import { ArenaNetClient } from './game/netClient';
import {
  applyMatchOutcome,
  getActiveSlotIndex,
  importSlotJson,
  loadAllSlotSummaries,
  loadSlot,
  resetSlot,
  saveSlot,
  setActiveSlotIndex,
  trainFruitMastery,
} from './game/storage';
import {
  AbilitySlot,
  CpuDifficulty,
  FruitId,
  GameMode,
  HudSnapshot,
  MatchEndResult,
  RoomStatePayload,
  SaveSlotData,
  ScreenPhase,
} from './game/types';

interface VictorySummary {
  result: MatchEndResult;
  beliEarned: number;
  xpEarned: number;
  bountyDelta: number;
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ArenaGameEngine | null>(null);
  const netRef = useRef<ArenaNetClient | null>(null);

  const [initialRoomCode] = useState(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('room');
      return p ? p.toUpperCase().slice(0, 6) : '';
    } catch {
      return '';
    }
  });

  const [activeSlot, setActiveSlot] = useState<SaveSlotData>(() => loadSlot(getActiveSlotIndex()));
  const [allSlots, setAllSlots] = useState<SaveSlotData[]>(() => loadAllSlotSummaries());
  const [mode, setMode] = useState<GameMode>('practice');
  const [devPractice, setDevPractice] = useState(false);
  const [phase, setPhase] = useState<ScreenPhase>('menu');
  const [showFruits, setShowFruits] = useState(false);
  const [showSave, setShowSave] = useState(false);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [victory, setVictory] = useState<VictorySummary | null>(null);

  // Real-time online state
  const [netStatus, setNetStatus] = useState<'disconnected' | 'connecting' | 'connected'>('disconnected');
  const [localPlayerId, setLocalPlayerId] = useState<string>('local_player');
  const [room, setRoom] = useState<RoomStatePayload | null>(null);
  const [netError, setNetError] = useState<string | null>(null);
  const [manualTouchOverride, setManualTouchOverride] = useState<boolean | null>(null);
  const [skillInterruptToken, setSkillInterruptToken] = useState(0);

  const activeSlotRef = useRef(activeSlot);
  const modeRef = useRef(mode);
  const localPlayerIdRef = useRef(localPlayerId);
  const roomRef = useRef(room);

  useEffect(() => {
    activeSlotRef.current = activeSlot;
  }, [activeSlot]);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);
  useEffect(() => {
    localPlayerIdRef.current = localPlayerId;
  }, [localPlayerId]);
  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    soundEngine.enabled = activeSlot.settings.soundEnabled;
  }, [activeSlot.settings.soundEnabled]);

  const recordMatchEnd = (result: MatchEndResult, usedMode: GameMode) => {
    const outcome = applyMatchOutcome(
      activeSlotRef.current,
      usedMode,
      localPlayerIdRef.current,
      roomRef.current?.code,
      result
    );
    setActiveSlot(outcome.updated);
    setAllSlots(loadAllSlotSummaries());
    setVictory({
      result,
      beliEarned: outcome.beliEarned,
      xpEarned: outcome.xpEarned,
      bountyDelta: outcome.bountyDelta,
    });
    setPhase('victory');
    soundEngine.victory();
  };

  // Mount WebSocket client + Three.js engine once
  useEffect(() => {
    const net = new ArenaNetClient({
      onStatusChange: (status) => setNetStatus(status),
      onWelcome: (pid) => {
        setLocalPlayerId(pid);
        engineRef.current?.updateConfig({ localPlayerId: pid });
      },
      onRoomState: (nextRoom) => {
        setNetError(null);
        setRoom(nextRoom);
        if (!nextRoom) {
          setPhase('menu');
          engineRef.current?.setPhase('menu');
          return;
        }
        if (nextRoom.status === 'lobby') {
          setMode('online');
          setVictory(null);
          setPhase('lobby');
          engineRef.current?.setMap(nextRoom.mapId);
          engineRef.current?.setPhase('lobby');
        }
      },
      onMatchStart: (nextRoom) => {
        setNetError(null);
        setRoom(nextRoom);
        setMode('online');
        setVictory(null);
        setShowFruits(false);
        setShowSave(false);
        setPhase('playing');
        engineRef.current?.updateConfig({
          mode: 'online',
          localPlayerId: localPlayerIdRef.current,
          balancedMode: nextRoom.balancedMode,
          cpuDifficulty: nextRoom.cpuDifficulty,
          mapId: nextRoom.mapId,
        });
        engineRef.current?.startOnlineMatchView();
      },
      onSnapshot: (snap) => {
        engineRef.current?.applyServerSnapshot(snap);
      },
      onMatchEnd: (result) => {
        recordMatchEnd(result, 'online');
      },
      onError: (msg) => {
        setNetError(msg);
      },
    });
    netRef.current = net;
    net.connect();

    const mount = canvasMountRef.current;
    if (!mount) return () => net.disconnect();

    const slot = activeSlotRef.current;
    const engine = new ArenaGameEngine(
      mount,
      {
        mode: 'practice',
        localPlayerId: localPlayerIdRef.current,
        playerName: slot.playerName,
        selectedFruit: slot.selectedFruit,
        masteryLevel: slot.mastery[slot.selectedFruit]?.level ?? 1,
        balancedMode: slot.settings.balancedMode,
        cpuDifficulty: slot.settings.cpuDifficulty,
        cameraShake: slot.settings.cameraShake,
        botCount: slot.settings.botCount,
        mapId: slot.settings.selectedMap,
      },
      {
        onHudUpdate: (snapshot) => setHud(snapshot),
        onMatchEnd: (result) => recordMatchEnd(result, 'practice'),
        onSendInput: (input) => netRef.current?.sendInput(input),
        onSendAction: (action, fruitSlot, aim, chargeRatio) =>
          netRef.current?.sendAction(action, fruitSlot, aim, chargeRatio),
        onInterruptHeldSkills: () => setSkillInterruptToken((t) => t + 1),
      }
    );
    engineRef.current = engine;

    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        setShowFruits(false);
        setShowSave(false);
        setPhase((prev) => {
          if (prev === 'playing') {
            if (modeRef.current === 'practice') engine.setPhase('paused');
            return 'paused';
          }
          if (prev === 'paused') {
            if (modeRef.current === 'practice') engine.setPhase('playing');
            return 'playing';
          }
          return prev;
        });
      }
    };
    window.addEventListener('keydown', onEsc);

    return () => {
      window.removeEventListener('keydown', onEsc);
      net.disconnect();
      netRef.current = null;
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync profile changes into engine (and room if inside lobby)
  useEffect(() => {
    engineRef.current?.updateConfig({
      localPlayerId,
      playerName: activeSlot.playerName,
      selectedFruit: activeSlot.selectedFruit,
      masteryLevel: activeSlot.mastery[activeSlot.selectedFruit]?.level ?? 1,
      balancedMode: activeSlot.settings.balancedMode,
      cpuDifficulty: activeSlot.settings.cpuDifficulty,
      cameraShake: activeSlot.settings.cameraShake,
      botCount: activeSlot.settings.botCount,
      mapId: room ? room.mapId : activeSlot.settings.selectedMap,
    });
  }, [activeSlot, localPlayerId, room]);

  const commitSlot = (next: SaveSlotData) => {
    const saved = saveSlot(next);
    setActiveSlot(saved);
    setAllSlots(loadAllSlotSummaries());
  };

  const handleSelectFruit = (fruitId: FruitId) => {
    soundEngine.uiClick();
    const next = { ...activeSlot, selectedFruit: fruitId };
    commitSlot(next);
    if (room) {
      netRef.current?.updateMember(
        fruitId,
        next.playerName,
        true,
        next.mastery[fruitId]?.level ?? 1
      );
    }
  };

  const handleTrainMastery = (fruitId: FruitId) => {
    const res = trainFruitMastery(activeSlot, fruitId);
    if (res.ok) {
      soundEngine.victory();
      setActiveSlot(res.updated);
      setAllSlots(loadAllSlotSummaries());
    }
    return { ok: res.ok, message: res.message };
  };

  const handleSelectMap = (mapId: MapId) => {
    soundEngine.uiClick();
    commitSlot({
      ...activeSlot,
      settings: {
        ...activeSlot.settings,
        selectedMap: mapId,
      },
    });
    engineRef.current?.setMap(mapId);
  };

  const handleCreateRoom = () => {
    soundEngine.uiClick();
    if (netStatus !== 'connected') {
      netRef.current?.connect();
      setNetError(
        'Servidor online no disponible en modo local. Puedes jugar Práctica offline o configurar VITE_WS_URL.'
      );
      return;
    }
    setNetError(null);
    netRef.current?.createRoom(
      activeSlot.playerName,
      activeSlot.selectedFruit,
      activeSlot.mastery[activeSlot.selectedFruit]?.level ?? 1,
      activeSlot.settings.balancedMode,
      activeSlot.settings.cpuDifficulty,
      activeSlot.settings.selectedMap
    );
  };

  const handleJoinRoom = (code: string) => {
    soundEngine.uiClick();
    if (netStatus !== 'connected') {
      netRef.current?.connect();
      setNetError(
        'Servidor online no disponible en modo local. Puedes jugar Práctica offline o configurar VITE_WS_URL.'
      );
      return;
    }
    setNetError(null);
    netRef.current?.joinRoom(
      code,
      activeSlot.playerName,
      activeSlot.selectedFruit,
      activeSlot.mastery[activeSlot.selectedFruit]?.level ?? 1
    );
  };

  const handleStartPractice = (devMode = false) => {
    setNetError(null);
    setShowFruits(false);
    setShowSave(false);
    setVictory(null);
    setMode('practice');
    setDevPractice(devMode);
    setPhase('playing');
    engineRef.current?.startPracticeMatch(devMode);
  };

  const handleLeaveToMenu = () => {
    soundEngine.uiClick();
    if (room) {
      netRef.current?.leaveRoom();
    }
    setRoom(null);
    setVictory(null);
    setDevPractice(false);
    setPhase('menu');
    engineRef.current?.setPhase('menu');
  };

  const handleReturnLobby = () => {
    soundEngine.uiClick();
    setVictory(null);
    netRef.current?.returnToLobby();
  };

  const handleSwitchSlot = (index: number) => {
    setActiveSlotIndex(index);
    setActiveSlot(loadSlot(index));
    setAllSlots(loadAllSlotSummaries());
    soundEngine.uiClick();
  };

  const handleImportJson = (jsonText: string) => {
    const imported = importSlotJson(activeSlot.slotIndex, jsonText);
    if (!imported) return false;
    setActiveSlot(imported);
    setAllSlots(loadAllSlotSummaries());
    return true;
  };

  const handleResetSlot = (index: number) => {
    const fresh = resetSlot(index);
    setActiveSlot(fresh);
    setAllSlots(loadAllSlotSummaries());
  };

  const handleToggleSound = () => {
    commitSlot({
      ...activeSlot,
      settings: {
        ...activeSlot.settings,
        soundEnabled: !activeSlot.settings.soundEnabled,
      },
    });
  };

  const showTouchControls =
    manualTouchOverride !== null
      ? manualTouchOverride
      : activeSlot.settings.touchControlsMode === 'always'
      ? true
      : activeSlot.settings.touchControlsMode === 'off'
      ? false
      : detectTouchDevice();

  const handleToggleTouchControls = () => {
    soundEngine.uiClick();
    setManualTouchOverride(!showTouchControls);
  };

  const handleTriggerSkill = (slot: AbilitySlot) => {
    engineRef.current?.triggerAction('skill', slot);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-sky-300">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Main Menu Overlay */}
      {phase === 'menu' && (
        <MainMenuOverlay
          save={activeSlot}
          initialRoomCode={initialRoomCode}
          netStatus={netStatus}
          errorMsg={netError}
          onSelectMap={handleSelectMap}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onStartPractice={() => handleStartPractice(false)}
          onStartDevPractice={() => handleStartPractice(true)}
          onOpenFruits={() => {
            soundEngine.uiClick();
            setShowFruits(true);
          }}
          onOpenSave={() => {
            soundEngine.uiClick();
            setShowSave(true);
          }}
        />
      )}

      {/* Online 4-Player Room Lobby */}
      {phase === 'lobby' && room && (
        <LobbyOverlay
          room={room}
          localPlayerId={localPlayerId}
          selectedFruit={activeSlot.selectedFruit}
          errorMsg={netError}
          onSelectFruit={handleSelectFruit}
          onAddBot={() => netRef.current?.addBot()}
          onRemoveBot={(botId) => netRef.current?.removeBot(botId)}
          onUpdateRoomSettings={(balancedMode: boolean, cpuDifficulty: CpuDifficulty, mapId?: MapId) =>
            netRef.current?.updateRoomSettings(balancedMode, cpuDifficulty, mapId ?? room.mapId)
          }
          onStartMatch={() => netRef.current?.startMatch()}
          onLeave={handleLeaveToMenu}
        />
      )}

      {/* Active Match HUD */}
      {(phase === 'playing' || phase === 'paused') && hud && (
        <>
          <MatchHud
            hud={hud}
            roomCode={mode === 'online' ? room?.code ?? null : null}
            balancedMode={mode === 'online' ? Boolean(room?.balancedMode) : activeSlot.settings.balancedMode}
            devPractice={mode === 'practice' && devPractice}
            soundEnabled={activeSlot.settings.soundEnabled}
            showTouchControls={showTouchControls}
            onToggleTouchControls={handleToggleTouchControls}
            onToggleSound={handleToggleSound}
            onPause={() => {
              soundEngine.uiClick();
              if (mode === 'practice') engineRef.current?.setPhase('paused');
              setPhase('paused');
            }}
            onZoom={(delta) => engineRef.current?.zoomCamera(delta)}
            onResetCamera={() => engineRef.current?.resetCamera()}
            onTriggerSkill={handleTriggerSkill}
            onSkillHoldStart={(slot) => engineRef.current?.beginSkillHold(slot)}
            onSkillHoldEnd={(slot) => engineRef.current?.endSkillHold(slot)}
            onAction={(action, slot) => engineRef.current?.triggerAction(action, slot)}
            onResetDummyStats={() => engineRef.current?.resetDummyStats()}
            interruptToken={skillInterruptToken}
          />

          {phase === 'playing' && showTouchControls && hud.localFighter && (
            <TouchControls
              localFighter={hud.localFighter}
              onJoystickMove={(x, y) => engineRef.current?.setJoystickInput(x, y)}
              onCameraRotate={(dyaw, dpitch) => engineRef.current?.rotateCamera(dyaw, dpitch)}
              onCameraZoom={(ddist) => engineRef.current?.zoomCamera(ddist)}
              onCameraReset={() => engineRef.current?.resetCamera()}
              onAction={(action, slot) => engineRef.current?.triggerAction(action, slot)}
              onSkillHoldStart={(slot) => engineRef.current?.beginSkillHold(slot)}
              onSkillHoldEnd={(slot) => engineRef.current?.endSkillHold(slot)}
              interruptToken={skillInterruptToken}
            />
          )}
        </>
      )}

      {/* Pause Overlay */}
      {phase === 'paused' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/75 p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-6 text-center shadow-2xl">
            <h2 className="font-display text-3xl font-extrabold text-white">
              {mode === 'online' ? 'Menú de Sala' : 'Pausa'}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {mode === 'online'
                ? 'La partida online continúa en vivo.'
                : 'El combate de práctica está en pausa.'}
            </p>
            <div className="flex flex-col gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => {
                  soundEngine.uiClick();
                  if (mode === 'practice') engineRef.current?.setPhase('playing');
                  setPhase('playing');
                }}
                className="flex items-center justify-center gap-2 w-full py-2.5 text-sm font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Volver al combate
              </button>
              {mode === 'practice' && (
                <button
                  type="button"
                  onClick={() => handleStartPractice(devPractice)}
                  className="flex items-center justify-center gap-2 w-full py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-xl cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  {devPractice ? 'Reiniciar práctica dev' : 'Reiniciar práctica'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowFruits(true)}
                className="flex items-center justify-center gap-2 w-full py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-xl cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-400" />
                Ver frutas y condiciones
              </button>
              <button
                type="button"
                onClick={() => setShowSave(true)}
                className="flex items-center justify-center gap-2 w-full py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-white rounded-xl cursor-pointer"
              >
                <Save className="w-4 h-4 text-sky-400" />
                Ajustes y guardado
              </button>
              <button
                type="button"
                onClick={handleLeaveToMenu}
                className="flex items-center justify-center gap-2 w-full py-2.5 text-sm font-semibold text-slate-300 hover:text-white rounded-xl cursor-pointer"
              >
                <Home className="w-4 h-4" />
                Menú principal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Victory Summary (4-player standings table) */}
      {phase === 'victory' && victory && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-slate-950/78 p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl">
            <div className="flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-xl bg-amber-400/20 text-amber-400 flex items-center justify-center mb-2">
                <Trophy className="w-6 h-6" />
              </div>
              <div className="text-xs text-slate-400">
                Fin del combate · {Math.round(victory.result.durationSec)}s
              </div>
              <h2 className="font-display text-3xl font-extrabold text-white mt-0.5">
                {victory.result.winnerId === 'draw'
                  ? '¡Empate!'
                  : `¡${victory.result.winnerName} gana!`}
              </h2>
            </div>

            <div className="my-4 border-y border-slate-800 py-3">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400">
                  <tr>
                    <th className="py-1 font-medium">#</th>
                    <th className="py-1 font-medium">Jugador</th>
                    <th className="py-1 font-medium">Fruta</th>
                    <th className="py-1 font-medium text-right">KO</th>
                    <th className="py-1 font-medium text-right">Daño</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {victory.result.standings.map((s, idx) => (
                    <tr key={s.id} className="text-slate-200">
                      <td className="py-2 font-mono-nums text-slate-400">{idx + 1}</td>
                      <td className="py-2 font-semibold">{s.name}</td>
                      <td className="py-2" style={{ color: FRUITS[s.fruitId].primaryColor }}>
                        {FRUITS[s.fruitId].name}
                      </td>
                      <td className="py-2 text-right font-mono-nums">{s.kills}</td>
                      <td className="py-2 text-right font-mono-nums font-bold">{s.damageDealt}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-around text-xs font-mono-nums mb-5">
              <div className="text-center">
                <div className="text-slate-400">Beli ganado</div>
                <div className="text-amber-400 font-bold text-base">+{victory.beliEarned}</div>
              </div>
              <div className="text-center">
                <div className="text-slate-400">Experiencia</div>
                <div className="text-emerald-400 font-bold text-base">+{victory.xpEarned} XP</div>
              </div>
              <div className="text-center">
                <div className="text-slate-400">Recompensa</div>
                <div
                  className={`font-bold text-base ${
                    victory.bountyDelta >= 0 ? 'text-sky-400' : 'text-rose-400'
                  }`}
                >
                  {victory.bountyDelta >= 0 ? `+${victory.bountyDelta}` : victory.bountyDelta}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {mode === 'online' && room ? (
                <button
                  type="button"
                  onClick={handleReturnLobby}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-extrabold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl cursor-pointer"
                >
                  <Users className="w-4 h-4" />
                  Volver a la sala
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleStartPractice(false)}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 text-sm font-extrabold bg-emerald-500 hover:bg-emerald-400 text-slate-950 rounded-xl cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  Revancha
                </button>
              )}
              <button
                type="button"
                onClick={handleLeaveToMenu}
                className="px-5 py-2.5 text-sm font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl cursor-pointer"
              >
                Menú
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Fruit Selector & Conditions Modal */}
      {showFruits && (
        <FruitModal
          save={activeSlot}
          onSelectFruit={handleSelectFruit}
          onTrainMastery={handleTrainMastery}
          onClose={() => {
            soundEngine.uiClick();
            setShowFruits(false);
          }}
        />
      )}

      {/* Save Manager & Settings Modal */}
      {showSave && (
        <SaveModal
          activeSlot={activeSlot}
          allSlots={allSlots}
          onSwitchSlot={handleSwitchSlot}
          onUpdateSlot={commitSlot}
          onImportJson={handleImportJson}
          onResetSlot={handleResetSlot}
          onClose={() => {
            soundEngine.uiClick();
            setShowSave(false);
          }}
        />
      )}
    </div>
  );
}
