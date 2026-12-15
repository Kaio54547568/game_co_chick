import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import type { Game3DHandle, CameraMode, QualityLevel, InteractiveCandidateSummary3D, InteractiveZone3D } from './game3d/types';
import { readGraphicsSettings } from './game3d/core/QualityManager';
import { getLevelConfig } from './game/levels/levelConfig';
import { eventBus } from './game/EventBus';
import {
  PlayerProfile,
  Gender,
  InventoryItem,
  CombatEnemy,
  PropActivityData,
  PropCategory,
} from './types/game';
import {
  StorageService,
  createDefaultProfile,
} from './services/storage';
import { soundService } from './services/sound';
import { ProgressionEngine } from './services/progressionEngine';
import { PropActivityService } from './services/propActivityService';

// UI Components
import { StartScreen } from './components/StartScreen';
import { TopHUD } from './components/TopHUD';
import { BottomNav } from './components/BottomNav';
import { DialogueModal } from './components/DialogueModal';
import { VocabularyModal } from './components/VocabularyModal';
import { ChallengeModal } from './components/ChallengeModal';
import { CombatOverlay } from './components/CombatOverlay';
import { InventoryModal } from './components/InventoryModal';
import { QuestListModal } from './components/QuestListModal';
import { VictoryModal } from './components/VictoryModal';
import { SettingsModal } from './components/SettingsModal';
import { TrainingModal } from './components/TrainingModal';
import { VirtualJoystickUI } from './components/VirtualJoystickUI';
import { UnitSelectModal } from './components/UnitSelectModal';
import { PropActivityModal } from './components/PropActivityModal';
import { Minimap } from './components/Minimap';
import { OpeningCutscene } from './components/OpeningCutscene';
import { Analytics } from '@vercel/analytics/react';
import { createUnitQuests } from './data/questsData';
import { evaluateUnitUnlocks } from './data/progressionBalance';

// The full practice bank is only needed after the player opens the tower.
const LearningTower = React.lazy(() => import('./components/LearningTower').catch(() => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <div role="alert" className="fixed inset-0 z-50 grid place-content-center bg-stone-950 p-5 text-center">
      Không tải được Tháp Văn Xương. Kiểm tra kết nối rồi tải lại trang.
      <button className="mt-3 min-h-11 text-amber-200" onClick={onClose}>Trở về</button>
    </div>
  ),
})));

// The world needs encounter IDs. Older saves can contain only the enemy ID
// or a boss flag. Adapt the view of that save, never rewrite its achievements.
function worldState(profile: PlayerProfile) {
  const unitId = profile.selectedUnitId || 'g10-u01';
  const unit = profile.unitStates?.[unitId];
  const level = getLevelConfig(unitId);
  const defeated = new Set(profile.defeatedEnemyIds || []);
  for (const mob of level.enemies) {
    if (defeated.has(mob.enemyId)) defeated.add(mob.encounterId);
  }
  if (profile.bossDefeated || unit?.bossDefeated || defeated.has(level.climax.enemy.id)) {
    defeated.add(level.climax.encounterId);
  }
  return {
    unitId,
    grade: profile.selectedGrade || level.grade,
    unitProgress: profile.unitProgress,
    defeatedEnemyIds: Array.from(defeated),
    completedPropIds: [...(unit?.completedPropIds ?? []), ...(profile.completedPropIds ?? [])],
  };
}

type WorldStatus = 'loading' | 'ready' | 'unavailable';
type Encounter = { enemy: CombatEnemy; encounterId?: string };

export const App: React.FC = () => {
  const [profile, setProfile] = useState<PlayerProfile | null>(() => StorageService.loadProfile());
  const [isGameStarted, setIsGameStarted] = useState<boolean>(false);
  const [showOpening, setShowOpening] = useState(false);

  // Modals
  const [showDialogue, setShowDialogue] = useState<boolean>(false);
  const [dialogueNpc, setDialogueNpc] = useState<string>('bang_chu');
  const [showVocabulary, setShowVocabulary] = useState<boolean>(false);
  const [showChallenge, setShowChallenge] = useState<boolean>(false);
  const [showCombat, setShowCombat] = useState<boolean>(false);
  const [combatEnemyType, setCombatEnemyType] = useState<
    'sword_disciple' | 'mist_demon' | 'boss_disorder' | string
  >('sword_disciple');
  const [activeCombatEnemy, setActiveCombatEnemy] = useState<CombatEnemy | null>(null);
  const [activeEncounterId, setActiveEncounterId] = useState<string | null>(null);
  const [showTraining, setShowTraining] = useState<boolean>(false);
  const [showTower, setShowTower] = useState(false);
  const dueCount = React.useMemo(() => {
    const now = Date.now();
    return Object.values(profile?.learningTower?.cards ?? {}).filter(m => m?.due <= now).length;
  }, [profile?.learningTower, showTower, isGameStarted]);
  const [showInventory, setShowInventory] = useState<boolean>(false);
  const [showQuests, setShowQuests] = useState<boolean>(false);
  const [showVictory, setShowVictory] = useState<boolean>(false);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [showUnitSelect, setShowUnitSelect] = useState<boolean>(false);
  const [showPropActivity, setShowPropActivity] = useState<boolean>(false);
  const [currentPropActivity, setCurrentPropActivity] = useState<PropActivityData | null>(null);

  // Interactive near zone status
  const [isNearZone, setIsNearZone] = useState<boolean>(false);
  const [nearZonePrompt, setNearZonePrompt] = useState<string>('');
  const [nearbyCandidates, setNearbyCandidates] = useState<InteractiveCandidateSummary3D[]>([]);
  const [selectedCandidateIndex, setSelectedCandidateIndex] = useState<number>(0);

  // Notification Toast
  const [notification, setNotification] = useState<string | null>(null);

  const game3dRef = useRef<Game3DHandle | null>(null);
  const gameContainerRef = useRef<HTMLDivElement>(null);
  const playArea = useRef<HTMLDivElement>(null);
  const [worldStatus, setWorldStatus] = useState<WorldStatus>('loading');
  const [retry, setRetry] = useState(0);
  const [graphics, setGraphics] = useState(readGraphicsSettings);
  const playing = isGameStarted && !!profile && !showOpening;
  const toastTimer = useRef<number>();
  const showNotification = (msg: string) => {
    window.clearTimeout(toastTimer.current);
    setNotification(msg);
    toastTimer.current = window.setTimeout(() => setNotification(null), 3000);
  };

  // Khóa di chuyển khi có bất kỳ modal nào mở
  const isAnyModalOpen =
    !isGameStarted ||
    showOpening ||
    showDialogue ||
    showVocabulary ||
    showChallenge ||
    showCombat ||
    showTraining ||
    showTower ||
    showInventory ||
    showQuests ||
    showVictory ||
    showSettings ||
    showUnitSelect ||
    showPropActivity;

  // Async imports can finish after a cutscene, reset or unit selection.
  // Use the last committed props, not a stale snapshot from the loading frame.
  const latest = useRef({ profile, isAnyModalOpen, graphics });
  useLayoutEffect(() => {
    latest.current = { profile, isAnyModalOpen, graphics };
    if (playArea.current) playArea.current.inert = isAnyModalOpen;
  }, [profile, isAnyModalOpen, graphics]);

  useEffect(() => {
    eventBus.emit('lockMovement', isAnyModalOpen);
  }, [isAnyModalOpen]);

  const loadedUnit = useRef<string>();
  useEffect(() => {
    if (!profile) return;
    StorageService.saveProfile(profile);
    const state = worldState(profile);
    // Side effects belong here, not inside a React state updater. StrictMode
    // can evaluate the updater twice, which used to tear down the map twice.
    if (loadedUnit.current && loadedUnit.current !== state.unitId) {
      loadedUnit.current = state.unitId;
      eventBus.emit('changeUnit', state);
    }
    eventBus.emit('updateUnitProgress', state.unitProgress);
    eventBus.emit('updateDefeatedEnemyIds', state.defeatedEnemyIds);
    eventBus.emit('updateCompletedPropIds', state.completedPropIds);
  }, [profile]);

  useEffect(() => {
    if (profile?.equipment) eventBus.emit('updatePlayerEquipment', profile.equipment);
  }, [profile?.equipment]);

  useEffect(() => {
    if (profile?.gender) eventBus.emit('changeGender', profile.gender);
  }, [profile?.gender]);

  useEffect(() => {
    const unbindCamera = eventBus.on('cameraModeChanged', (cameraMode: CameraMode) => {
      setGraphics(prev => ({ ...prev, cameraMode }));
    });
    const unbindQuality = eventBus.on('qualityChanged', (quality: QualityLevel) => {
      setGraphics(prev => ({ ...prev, quality }));
    });
    const unbindFps = eventBus.on('setShowFps', (showFps: boolean) => {
      setGraphics(prev => ({ ...prev, showFps }));
    });
    return () => {
      unbindCamera();
      unbindQuality();
      unbindFps();
      window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    const unsubDialogue = eventBus.on('openDialogue', (npcId: string) => {
      setDialogueNpc(npcId);
      setShowDialogue(true);
    });

    const unsubTangKinhCac = eventBus.on('openTangKinhCac', () => {
      setShowVocabulary(true);
    });

    const unsubTraining = eventBus.on('openTraining', () => {
      setShowTraining(true);
    });

    const unsubMobCombat = eventBus.on('openMobCombat', (payload: Encounter | string) => {
      if (payload && typeof payload === 'object' && payload.enemy) {
        setActiveCombatEnemy(payload.enemy);
        setActiveEncounterId(payload.encounterId || null);
        setCombatEnemyType(payload.enemy.id);
      } else {
        const enemyId = typeof payload === 'string' ? payload : 'sword_disciple';
        setActiveCombatEnemy(null);
        setActiveEncounterId(`${latest.current.profile?.selectedUnitId || 'g10-u01'}_enc_${enemyId}`);
        setCombatEnemyType(enemyId);
      }
      setShowCombat(true);
    });

    const unsubBossCombat = eventBus.on('openBossCombat', (payload?: Encounter) => {
      if (payload && payload.enemy) {
        setActiveCombatEnemy(payload.enemy);
        setActiveEncounterId(payload.encounterId || null);
        setCombatEnemyType(payload.enemy.id);
      } else {
        setActiveCombatEnemy(null);
        setActiveEncounterId(`${latest.current.profile?.selectedUnitId || 'g10-u01'}_boss`);
        setCombatEnemyType('boss_disorder');
      }
      setShowCombat(true);
    });

    const unsubNearZone = eventBus.on(
      'nearInteractiveZone',
      (data: {
        near: boolean;
        zone: InteractiveZone3D | null;
        candidates?: InteractiveCandidateSummary3D[];
        selectedIndex?: number;
      }) => {
        setIsNearZone(data.near);
        setNearZonePrompt(data.zone?.prompt || '');
        setNearbyCandidates(data.candidates || []);
        setSelectedCandidateIndex(data.selectedIndex ?? 0);
      }
    );

    const unsubNotify = eventBus.on('showNotification', (msg: string) => {
      showNotification(msg);
    });

    const unsubPropActivity = eventBus.on(
      'openPropActivity',
      (data: { unitId: string; propId: string; propName: string; category?: PropCategory }) => {
        const activity = PropActivityService.getPropActivity(data.unitId, data.propId);
        if (activity) {
          setCurrentPropActivity(activity);
          setShowPropActivity(true);
        } else {
          showNotification(`Chưa có bài học cho ${data.propName}`);
        }
      }
    );

    return () => {
      unsubDialogue();
      unsubTangKinhCac();
      unsubTraining();
      unsubMobCombat();
      unsubBossCombat();
      unsubNearZone();
      unsubNotify();
      unsubPropActivity();
    };
  }, []);

  useEffect(() => {
    const host = gameContainerRef.current;
    if (!playing || !host) return;
    let disposed = false;
    let failed = false;
    setWorldStatus('loading');
    const unavailable = (error: unknown) => {
      if (disposed || failed) return;
      failed = true;
      console.warn('Không thể khởi chạy thế giới 3D.', error);
      setWorldStatus('unavailable');
    };
    async function mount(parent: HTMLElement) {
      const { createGame3D } = await import('./game3d');
      const { profile: save, isAnyModalOpen, graphics } = latest.current;
      if (disposed || !save) return;
      const world = createGame3D(parent, {
        ...worldState(save),
        name: save.name,
        gender: save.gender,
        equipment: save.equipment,
        movementLocked: isAnyModalOpen,
        quality: graphics.quality,
        cameraMode: graphics.cameraMode,
        onWebGLFallback: unavailable,
      });
      if (failed || disposed) {
        world.destroy();
        return;
      }
      game3dRef.current = world;
      loadedUnit.current = world.getCurrentUnitId();
      setWorldStatus('ready');
    }
    void mount(host).catch(unavailable);
    return () => {
      disposed = true;
      loadedUnit.current = undefined;
      game3dRef.current?.destroy();
      game3dRef.current = null;
    };
  }, [playing, retry]);

  const handleStartNewGame = (name: string, gender: Gender) => {
    setProfile(createDefaultProfile(name, gender));
    setIsGameStarted(true);
    setShowOpening(true);
  };

  const handleResumeGame = () => {
    if (profile) {
      setIsGameStarted(true);
      showNotification(`Chào mừng trở lại, ${profile.name}!`);
    }
  };

  const handleResetProgress = () => {
    game3dRef.current?.destroy();
    game3dRef.current = null;
    setIsNearZone(false);
    setNotification(null);
    setWorldStatus('loading');
    setProfile(null);
    setIsGameStarted(false);
  };

  const handleSelectUnit = (unitId: string, grade: 10 | 11 | 12) => {
    const uNum = parseInt(unitId.split('-u')[1] || '1', 10);
    showNotification(`Đã mở bài ${uNum} · Lớp ${grade}`);
    setProfile((prev) => {
      if (!prev) return prev;
      const currentUnitId = prev.selectedUnitId || 'g10-u01';
      const updatedStates = { ...(prev.unitStates || {}) };

      // Sync active unit fields into unitStates
      if (updatedStates[currentUnitId]) {
        updatedStates[currentUnitId] = {
          ...updatedStates[currentUnitId],
          progress: prev.unitProgress,
          quests: prev.quests,
          currentQuestIndex: prev.currentQuestIndex,
          defeatedMobs: prev.defeatedMobs,
          defeatedEnemyIds: prev.defeatedEnemyIds,
          bossDefeated: prev.bossDefeated,
          learnedVocabIds: prev.learnedVocabIds,
          completedPropIds: updatedStates[currentUnitId].completedPropIds || [],
          guardianQuestStates: (prev.guardianQuestStates && prev.guardianQuestStates[currentUnitId]) || updatedStates[currentUnitId].guardianQuestStates || {},
          isCompleted: prev.bossDefeated || prev.unitProgress >= 100,
          lastPlayedAt: Date.now(),
        };
      }

      const evaluatedStates = evaluateUnitUnlocks(updatedStates);

      const targetState = evaluatedStates[unitId] || {
        unitId,
        grade,
        unitNumber: uNum,
        progress: 0,
        isUnlocked: true,
        isCompleted: false,
        quests: createUnitQuests(unitId, uNum, `Unit ${uNum}`),
        currentQuestIndex: 0,
        defeatedMobs: 0,
        defeatedEnemyIds: [],
        bossDefeated: false,
        learnedVocabIds: [],
        completedPropIds: [],
        guardianQuestStates: {},
        lastPlayedAt: Date.now(),
      };
      evaluatedStates[unitId] = targetState;

      const updatedProfile: PlayerProfile = {
        ...prev,
        selectedGrade: grade,
        selectedUnitId: unitId,
        unitStates: evaluatedStates,
        unitProgress: targetState.progress,
        quests: targetState.quests,
        currentQuestIndex: targetState.currentQuestIndex,
        defeatedMobs: targetState.defeatedMobs,
        defeatedEnemyIds: targetState.defeatedEnemyIds,
        bossDefeated: targetState.bossDefeated,
        learnedVocabIds: targetState.learnedVocabIds,
      };

      return updatedProfile;
    });
  };


  // Xử lý tiến trình nhiệm vụ (Quest progression)
  const currentQuest = profile?.quests.find(
    (q) => q.status === 'available' || q.status === 'in_progress'
  );

  const advanceQuest = (questId: string) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const res = ProgressionEngine.advanceQuest(prev, questId);
      if (res.profile === prev) return prev;

      soundService.playGong();
      showNotification(
        `Xong việc! +${res.progressGain}% bài học · +${res.xpGained} điểm`
      );

      if (res.didLevelUp) {
        soundService.playLevelUp();
        showNotification(`Lên cấp ${res.profile.stats.level}!`);
      }

      return res.profile;
    });
  };

  // Học từ vựng tại Tàng Kinh Các
  const handleLearnVocab = (vocabId: string) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const res = ProgressionEngine.learnVocab(prev, vocabId);
      if (res.profile === prev) return prev;

      if (res.didCompleteQuest2) {
        soundService.playGong();
        showNotification('Đã học 6 từ! Thử trả lời câu hỏi nhé.');
      }

      if (res.didLevelUp) {
        soundService.playLevelUp();
        showNotification(`Lên cấp ${res.profile.stats.level}!`);
      }

      return res.profile;
    });
  };

  // Hoàn thành thử thách Phong Ấn Tri Thức (Quest 3)
  const handleCompleteChallenge = () => {
    setProfile((prev) => {
      if (!prev) return prev;
      const res = ProgressionEngine.completeChallenge(prev);
      if (res.profile === prev) return prev;

      soundService.playGong();
      showNotification('Trả lời đúng! Bạn nhận được kiếm mới.');

      if (res.didLevelUp) {
        soundService.playLevelUp();
        showNotification(`Lên cấp ${res.profile.stats.level}!`);
      }

      return res.profile;
    });
  };

  // Khi thắng quái hoặc Boss
  const handleCombatVictory = (
    enemy: CombatEnemy,
    isBossPhase2Defeated: boolean,
    remainingPlayerHp: number
  ) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const res = ProgressionEngine.processCombatVictory(
        prev,
        enemy,
        isBossPhase2Defeated,
        remainingPlayerHp,
        activeEncounterId || undefined
      );
      if (res.wasAlreadyDefeated) return prev;

      if (res.didLevelUp) {
        soundService.playLevelUp();
        showNotification(`Lên cấp ${res.profile.stats.level}! Máu đã đầy.`);
      }

      if (res.didCompleteQuest4) {
        soundService.playGong();
        showNotification('Đường đến trận cuối đã mở!');
      }

      if (res.didCompleteBoss) {
        soundService.playVictory();
        setShowVictory(true);
      } else if (!res.didCompleteQuest4) {
        showNotification(`Thắng rồi! +${enemy.xpReward} điểm`);
      }

      return res.profile;
    });
  };

  const handleSyncHp = (hp: number) => {
    setProfile((prev) => (prev ? ProgressionEngine.syncHp(prev, hp) : prev));
  };

  const handlePlayerTakeDamage = (damage: number) => {
    setProfile((prev) => (prev ? ProgressionEngine.takeDamage(prev, damage) : prev));
  };

  const handleAnswerKnowledge = (
    knowledgeItemIds: string[],
    isCorrect: boolean,
    responseTimeSec: number
  ) => {
    setProfile((prev) => {
      if (!prev) return prev;
      return ProgressionEngine.recordKnowledgeAnswer(
        prev,
        knowledgeItemIds,
        isCorrect,
        responseTimeSec
      );
    });
  };

  const handleCompleteTraining = () => {
    setProfile((prev) => {
      if (!prev) return prev;
      const res = ProgressionEngine.completeTrainingSession(prev, 25);
      if (res.didLevelUp) {
        soundService.playLevelUp();
        showNotification(`Lên cấp ${res.profile.stats.level}!`);
      } else {
        showNotification('Tập xong! +25 điểm');
      }
      return res.profile;
    });
  };

  // Hoàn thành tương tác học tập đạo cụ (Prop Activity)
  const handleCompletePropActivity = (activity: PropActivityData) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const res = ProgressionEngine.completePropActivity(
        prev,
        activity.unitId,
        activity.propId,
        activity.reward.xp,
        activity.reward.unitProgressGain,
        activity.question.knowledgeItemIds || []
      );

      if (res.isFirstCompletion) {
        showNotification(
          `Đã khám phá ${activity.propName}! +${res.xpGained} điểm`
        );
        if (res.didLevelUp) {
          soundService.playLevelUp();
          showNotification(
            `Lên cấp ${res.profile.stats.level}!`
          );
        }
      }
      return res.profile;
    });
  };

  // Trang bị vật phẩm
  const handleEquipItem = (item: InventoryItem) => {
    setProfile((prev) => {
      if (!prev) return prev;
      const updated = ProgressionEngine.equipItem(prev, item);
      showNotification(`Đã dùng ${item.name}. Sức mạnh: ${updated.stats.congLuc}`);
      return updated;
    });
  };

  // Tháo trang bị
  const handleUnequipItem = (slot: 'weapon' | 'accessory' | 'manual') => {
    setProfile((prev) => {
      if (!prev) return prev;
      const itemToUnequip = prev.equipment[slot];
      if (!itemToUnequip) return prev;
      const updated = ProgressionEngine.unequipItem(prev, slot);
      showNotification(`Đã tháo ${itemToUnequip.name}.`);
      return updated;
    });
  };

  return (
    <div className="game-shell relative w-screen overflow-hidden bg-[#0c0d10] font-sans">
      <div ref={playArea}>
        <div ref={gameContainerRef} id="game-container" data-world={playing ? worldStatus : 'inactive'}
          className="w-full h-full absolute inset-0 z-0 overflow-hidden" />
        {playing && worldStatus === 'loading' && (
          <div role="status" className="world-wait absolute inset-0 grid place-items-center text-sm text-amber-100">
            Đang mở cổng Sơn Môn…
          </div>
        )}
        {playing && worldStatus === 'unavailable' && (
          <div className="world-wait absolute inset-0 grid place-items-center overflow-y-auto px-4 py-6">
            <section className="max-w-sm rounded-2xl border border-amber-400/40 bg-stone-950/90 p-5 text-center shadow-xl">
              <h2 role="alert" className="text-lg font-bold text-amber-200">Chưa mở được thế giới 3D</h2>
              <p className="mt-2 text-sm text-stone-200">Kiểm tra kết nối và WebGL 2 trên trình duyệt. Bạn vẫn có thể học từ và luyện tập với tiến độ hiện tại.</p>
              <button onClick={() => setRetry(n => n + 1)} className="mt-4 min-h-11 w-full rounded-xl bg-amber-300 font-bold text-stone-950">Thử lại</button>
              <div className="mt-2 grid grid-cols-2 gap-2 text-sm text-amber-100">
                <button className="min-h-11 rounded-xl bg-white/10" onClick={() => setShowVocabulary(true)}>Học từ</button>
                <button className="min-h-11 rounded-xl bg-white/10" onClick={() => setShowTraining(true)}>Luyện tập</button>
                <button className="col-span-2 min-h-11 rounded-xl bg-white/10" onClick={() => setShowTower(true)}>Tháp Văn Xương</button>
              </div>
            </section>
          </div>
        )}

        {playing && worldStatus === 'ready' && profile && (
          <>
            <TopHUD
              profile={profile}
              currentQuest={currentQuest}
              onOpenQuestModal={() => setShowQuests(true)}
              onOpenUnitSelect={() => setShowUnitSelect(true)}
            />

            <Minimap
              blocked={isAnyModalOpen}
              profile={profile}
              currentQuest={currentQuest}
              onOpenQuestModal={() => setShowQuests(true)}
            />

            <BottomNav
              onOpenTower={() => setShowTower(true)}
              towerDue={dueCount}
              onOpenQuests={() => setShowQuests(true)}
              onOpenVocabulary={() => setShowVocabulary(true)}
              onOpenInventory={() => setShowInventory(true)}
              onOpenSettings={() => setShowSettings(true)}
              isNearZone={isNearZone}
              nearZonePrompt={nearZonePrompt}
              candidates={nearbyCandidates}
              selectedIndex={selectedCandidateIndex}
            />

            {/* Virtual Joystick for Touch Devices */}
            <VirtualJoystickUI />
          </>
        )}
      </div>

      {/* Toast Notification */}
      {notification && (
        <div className="game-toast fixed left-1/2 -translate-x-1/2 z-50 pointer-events-none animate-fadeIn" role="status" aria-live="polite">
          <div className="max-w-[min(88vw,28rem)] px-4 py-2.5 rounded-2xl bg-stone-950/88 border border-white/15 shadow-xl text-stone-100 text-xs sm:text-sm font-medium text-center backdrop-blur-md">
            {notification}
          </div>
        </div>
      )}

      {/* Start Screen */}
      {!isGameStarted && (
        <StartScreen
          existingProfile={profile}
          onStartNewGame={handleStartNewGame}
          onResumeGame={handleResumeGame}
        />
      )}

      {showOpening && profile && (
        <OpeningCutscene playerName={profile.name} onFinish={() => setShowOpening(false)} />
      )}

      {/* Dialogue Modal */}
      {showDialogue && profile && (
        <DialogueModal
          npcId={dialogueNpc}
          selectedUnitId={profile.selectedUnitId || 'g10-u01'}
          currentQuest={currentQuest}
          profile={profile}
          onUpdateProfile={(updated) => setProfile(updated)}
          onAdvanceQuest={advanceQuest}
          onOpenVocabulary={() => setShowVocabulary(true)}
          onOpenChallenge={() => setShowChallenge(true)}
          onOpenTraining={() => setShowTraining(true)}
          onAnswerKnowledge={handleAnswerKnowledge}
          onClose={() => setShowDialogue(false)}
        />
      )}

      {/* Vocabulary Modal (Bí Điển Tri Thức) */}
      {showVocabulary && profile && (
        <VocabularyModal
          currentQuest={currentQuest}
          learnedVocabIds={profile.learnedVocabIds}
          knowledgeMastery={profile.knowledgeMastery || {}}
          selectedUnitId={profile.selectedUnitId || 'g10-u01'}
          onLearnVocab={handleLearnVocab}
          onAdvanceQuest={advanceQuest}
          onStartChallenge={() => {
            setShowVocabulary(false);
            setShowChallenge(true);
          }}
          onClose={() => setShowVocabulary(false)}
        />
      )}

      {/* Challenge Modal (Phong Ấn Tri Thức) */}
      {showChallenge && profile && (
        <ChallengeModal
          currentQuest={currentQuest}
          knowledgeMastery={profile.knowledgeMastery || {}}
          selectedUnitId={profile.selectedUnitId || 'g10-u01'}
          onCompleteChallenge={handleCompleteChallenge}
          onAnswerKnowledge={handleAnswerKnowledge}
          onClose={() => setShowChallenge(false)}
        />
      )}

      {/* Combat Overlay (Combat arena) */}
      {showCombat && profile && (
        <CombatOverlay
          quality={graphics.quality}
          profile={profile}
          enemyType={combatEnemyType}
          combatEnemy={activeCombatEnemy}
          encounterId={activeEncounterId || undefined}
          onCombatVictory={handleCombatVictory}
          onPlayerTakeDamage={handlePlayerTakeDamage}
          onSyncHp={handleSyncHp}
          onAnswerKnowledge={handleAnswerKnowledge}
          onClose={() => setShowCombat(false)}
        />
      )}

      {showTower && profile && (
        <React.Suspense fallback={
          <div className="fixed inset-0 z-50 grid place-content-center bg-stone-950/90 text-center" role="status">
            Đang mở Tháp Văn Xương…
            <button className="mt-3 min-h-11 text-amber-200" onClick={() => setShowTower(false)}>Trở về</button>
          </div>
        }>
          <LearningTower profile={profile} setProfile={setProfile} onClose={() => setShowTower(false)} />
        </React.Suspense>
      )}

      {/* Training Modal (Cọc Luyện Công Trúc Lâm) */}
      {showTraining && profile && (
        <TrainingModal
          profile={profile}
          isOpen={showTraining}
          onClose={() => setShowTraining(false)}
          onAnswerKnowledge={handleAnswerKnowledge}
          onCompleteTraining={handleCompleteTraining}
        />
      )}

      {/* Inventory Modal */}
      {showInventory && profile && (
        <InventoryModal
          profile={profile}
          onEquipItem={handleEquipItem}
          onUnequipItem={handleUnequipItem}
          onClose={() => setShowInventory(false)}
        />
      )}

      {/* Quest List Modal */}
      {showQuests && profile && (
        <QuestListModal profile={profile} onClose={() => setShowQuests(false)} />
      )}

      {/* Unit Selection Modal */}
      {showUnitSelect && profile && (
        <UnitSelectModal
          profile={profile}
          isOpen={showUnitSelect}
          onClose={() => setShowUnitSelect(false)}
          onSelectUnit={handleSelectUnit}
        />
      )}

      {/* Victory Celebration Modal */}
      {showVictory && profile && (
        <VictoryModal
          profile={profile}
          onOpenTower={() => {
            setShowVictory(false);
            setShowTower(true);
          }}
          onContinue={() => setShowVictory(false)}
          onOpenInventory={() => {
            setShowVictory(false);
            setShowInventory(true);
          }}
        />
      )}

      {/* Settings Modal */}
      {showSettings && (
        <SettingsModal
          graphics={graphics}
          onResetProgress={handleResetProgress}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Prop Learning Activity Modal */}
      {showPropActivity && currentPropActivity && profile && (
        <PropActivityModal
          activity={currentPropActivity}
          profile={profile}
          isOpen={showPropActivity}
          onClose={() => setShowPropActivity(false)}
          onComplete={handleCompletePropActivity}
        />
      )}
      {/* Vercel Web Analytics */}
      <Analytics />
    </div>
  );
};
export default App;
