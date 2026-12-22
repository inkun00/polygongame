import { useCallback, useEffect, useRef, useState } from 'react';
import { GameIcon } from './components/GameIcon';
import { HallOfFameModal } from './components/HallOfFameModal';
import { ParticleCanvas, type ParticleCanvasHandle } from './components/ParticleCanvas';
import { PolygonQuizMode } from './components/PolygonQuizMode';
import { RoyalAcidDrain } from './components/RoyalAcidDrain';
import { RoyalArmyBattle } from './components/RoyalArmyBattle';
import { RoyalIceBridge } from './components/RoyalIceBridge';
import { RoyalMineBoard } from './components/RoyalMineBoard';
import { RoyalMonsterDoor } from './components/RoyalMonsterDoor';
import { RoyalPatternBlocks } from './components/RoyalPatternBlocks';
import { sound } from './game/audio';
import {
  checkTop10Qualification,
  submitHallOfFameEntry,
  type HallOfFameMode,
} from './game/supabase';
import type { DifficultyMode, GamePhase } from './game/types';

type ActiveGame = HallOfFameMode;

export default function App() {
  const [phase, setPhase] = useState<GamePhase>('title');
  const [activeGame, setActiveGame] = useState<ActiveGame>('mine');
  const [mode, setMode] = useState<DifficultyMode>('basic');
  const [missionIndex, setMissionIndex] = useState(0);
  const [clearedTiles, setClearedTiles] = useState(0);
  const [score, setScore] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [toast, setToast] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const [muted, setMuted] = useState(false);

  // Hall of Fame (Supabase TOP 10) state
  const [hofOpen, setHofOpen] = useState(false);
  const [hofMode, setHofMode] = useState<HallOfFameMode>('mine');
  const [hofHighlightId, setHofHighlightId] = useState<string | null>(null);
  const [top10Eligible, setTop10Eligible] = useState(false);
  const [top10Rank, setTop10Rank] = useState(0);
  const [nicknameInput, setNicknameInput] = useState('');
  const [hofSubmitting, setHofSubmitting] = useState(false);
  const [hofSavedId, setHofSavedId] = useState<string | null>(null);
  const [hofSaveMsg, setHofSaveMsg] = useState<string | null>(null);

  const particlesRef = useRef<ParticleCanvasHandle | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const phaseRef = useRef<GamePhase>(phase);
  const clearedTilesRef = useRef(0);
  const mistakesRef = useRef(0);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    clearedTilesRef.current = clearedTiles;
  }, [clearedTiles]);
  useEffect(() => {
    mistakesRef.current = mistakes;
  }, [mistakes]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showToast = useCallback((text: string, type: 'ok' | 'err') => {
    setToast({ text, type });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), type === 'ok' ? 1500 : 2100);
  }, []);

  useEffect(() => {
    setToast(null);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
  }, [phase, missionIndex, activeGame]);

  const resetHofPrompt = () => {
    setTop10Eligible(false);
    setTop10Rank(0);
    setHofSavedId(null);
    setHofSaveMsg(null);
    setHofHighlightId(null);
  };

  const evaluateTop10 = useCallback((gameMode: HallOfFameMode, finalScore: number, finalMistakes: number) => {
    setTop10Eligible(false);
    setTop10Rank(0);
    setHofSavedId(null);
    setHofSaveMsg(null);
    if (finalScore <= 0) return;
    checkTop10Qualification(gameMode, finalScore, finalMistakes).then((res) => {
      if (res.qualifies) {
        setTop10Eligible(true);
        setTop10Rank(res.predictedRank);
      }
    });
  }, []);

  const handleRegisterHallOfFame = async () => {
    const clean = nicknameInput.trim();
    if (!clean) {
      sound.playError();
      setHofSaveMsg('닉네임을 1~16자로 입력해 주세요.');
      return;
    }
    setHofSubmitting(true);
    setHofSaveMsg(null);
    const res = await submitHallOfFameEntry({
      mode: activeGame,
      nickname: clean,
      score,
      mistakes,
      cleared: phase === 'victory',
    });
    setHofSubmitting(false);
    setHofSavedId(res.saved.id);
    setHofHighlightId(res.saved.id);
    setTop10Eligible(false);
    sound.playVictory();
    setHofSaveMsg(
      res.source === 'supabase'
        ? `🏆 '${res.saved.nickname}' 기록이 Supabase 명예의 전당에 등록되었습니다!`
        : `🏆 '${res.saved.nickname}' 기록이 명예의 전당(로컬)에 등록되었습니다!`
    );
  };

  const openHallOfFame = (targetMode?: HallOfFameMode) => {
    sound.playClick();
    setHofMode(targetMode ?? activeGame);
    setHofOpen(true);
  };

  const startMine = (chosenMode: DifficultyMode) => {
    sound.unlock();
    sound.playClick();
    resetHofPrompt();
    setActiveGame('mine');
    setMode(chosenMode);
    setMissionIndex(0);
    setClearedTiles(0);
    setScore(0);
    setMistakes(0);
    setPhase('playing');
  };

  const startSubgame = (game: Exclude<ActiveGame, 'mine'>) => {
    sound.unlock();
    sound.playClick();
    resetHofPrompt();
    setActiveGame(game);
    setScore(0);
    setMistakes(0);
    setPhase('playing');
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    sound.muted = next;
    if (!next) sound.playClick();
  };

  const handleMistake = useCallback((reason: string) => {
    setMistakes((m) => m + 1);
    showToast(`⚠️ ${reason}`, 'err');
  }, [showToast]);

  const handleMissionComplete = useCallback(() => {
    sound.playRescue(2);
    const nextStage = missionIndex + 2;
    setScore((s) => s + 300 + missionIndex * 80);
    setMissionIndex((prev) => prev + 1);
    showToast(`STAGE ${missionIndex + 1} 돌파! STAGE ${nextStage} — 위협 속도가 더 빨라집니다!`, 'ok');
  }, [missionIndex, showToast]);

  const handleKingCrushed = useCallback(() => {
    if (phaseRef.current !== 'playing') return;
    const mineFinalScore = clearedTilesRef.current * 100;
    setScore(mineFinalScore);
    sound.playDefeat();
    setPhase('defeat');
    evaluateTop10('mine', mineFinalScore, mistakesRef.current);
  }, [evaluateTop10]);

  const handleSubgameComplete = useCallback(
    (finalScore: number, finalMistakes: number) => {
      setScore(finalScore);
      setMistakes(finalMistakes);
      setPhase('victory');
      evaluateTop10(activeGame, finalScore, finalMistakes);
    },
    [activeGame, evaluateTop10]
  );

  const handleSubgameDefeat = useCallback(
    (finalScore: number, finalMistakes: number) => {
      setScore(finalScore);
      setMistakes(finalMistakes);
      setPhase('defeat');
      evaluateTop10(activeGame, finalScore, finalMistakes);
    },
    [activeGame, evaluateTop10]
  );

  return (
    <div className="app-backdrop">
      <ParticleCanvas ref={particlesRef} />

      <div
        className={`game-shell mine-shell ${
          phase === 'playing' && activeGame === 'battle'
            ? 'battle-wide-shell'
            : phase === 'playing' && (activeGame === 'ice' || activeGame === 'quiz')
              ? 'tall-stage-shell'
              : ''
        }`}
      >
        <div className="top-utility">
          <button type="button" className="util-btn" onClick={() => setPhase('title')} title="처음 화면">
            <GameIcon name="castle" size={20} alt="처음 화면" />
          </button>
          <div className="util-right">
            <button
              type="button"
              className="util-btn util-btn--hof"
              onClick={() => openHallOfFame(phase === 'title' ? 'mine' : activeGame)}
              title="명예의 전당 (TOP 10)"
            >
              <GameIcon name="trophy" size={20} alt="명예의 전당" />
            </button>
            <button type="button" className="util-btn util-btn--audio" onClick={toggleMute} title={muted ? '소리 켜기' : '소리 끄기'}>
              {muted ? 'MUTE' : 'SFX'}
            </button>
          </div>
        </div>

        {/* TITLE HUB */}
        {phase === 'title' && (
          <div className="mine-title-screen">
            <div className="mine-title-hero">
              <img src="/assets/mine-bg.jpg" alt="" className="mine-bg-img" />
              <img src="/assets/drill-wall.png" alt="" className="title-drill-preview" />
              <img src="/assets/king-panic.png" alt="왕" className="title-king-preview king-sprite-panic" />
            </div>
            <div className="mine-title-body">
              <h1 className="game-title">다각형 왕국 구출작전</h1>
              <p className="game-subtitle">
                영상 속 3가지 구출 게임 + <strong>단원평가 퀴즈</strong>
              </p>

              <div className="mode-cards">
                <div className="mode-group-box">
                  <div className="mode-group-title">
                    <GameIcon name="mine" size={18} /> 광산 드릴 구출 (무한 스테이지 · 물리 다각형 구출)
                  </div>
                  <div className="mode-row-3">
                    <button type="button" className="mini-mode-btn is-blue" onClick={() => startMine('basic')}>
                      기본 도전
                    </button>
                    <button type="button" className="mini-mode-btn is-red" onClick={() => startMine('advanced')}>
                      심화 도전
                    </button>
                    <button type="button" className="mini-mode-btn is-green" onClick={() => startMine('practice')}>
                      자유 연습
                    </button>
                  </div>
                </div>

                <div className="mode-row-2">
                  <button type="button" className="mode-btn mode-acid" onClick={() => startSubgame('acid')}>
                    <span className="mode-tag">무한 · 물리 액체</span>
                    <strong><GameIcon name="acid" size={20} /> 슬라임 배수</strong>
                    <small>초록 산성액 빼내기</small>
                  </button>
                  <button type="button" className="mode-btn mode-monster" onClick={() => startSubgame('monster')}>
                    <span className="mode-tag">무한 · 괴물 손</span>
                    <strong><GameIcon name="monster" size={20} /> 문지기 구출</strong>
                    <small>돌벽·괴물 손 막기</small>
                  </button>
                </div>

                <div className="mode-row-2">
                  <button type="button" className="mode-btn mode-quiz" onClick={() => startSubgame('quiz')}>
                    <span className="mode-tag">무한 · 10개 봉인</span>
                    <strong><GameIcon name="quiz" size={20} /> 불길의 성문</strong>
                    <small>단원평가 글자 퍼즐</small>
                  </button>
                  <button type="button" className="mode-btn mode-ice" onClick={() => startSubgame('ice')}>
                    <span className="mode-tag">무한 · 짝 맞추기</span>
                    <strong><GameIcon name="ice" size={20} /> 얼음 다리</strong>
                    <small>다각형 성질 매칭</small>
                  </button>
                </div>

                <div className="mode-row-2">
                  <button type="button" className="mode-btn mode-battle" onClick={() => startSubgame('battle')}>
                    <span className="mode-tag">무한 · 1:1 P2P</span>
                    <strong><GameIcon name="battle" size={20} /> 왕국 대결전</strong>
                    <small>대각선·단답 4병과 전쟁</small>
                  </button>
                  <button type="button" className="mode-btn mode-pattern" onClick={() => startSubgame('pattern')}>
                    <span className="mode-tag">무한 · 모양 조각</span>
                    <strong><GameIcon name="pattern" size={20} /> 모양 조각 성벽</strong>
                    <small>다각형 빈틈없이 채우기</small>
                  </button>
                </div>

                <button type="button" className="hof-hub-btn" onClick={() => openHallOfFame('mine')}>
                  <GameIcon name="trophy" size={20} /> 모드별 명예의 전당 (TOP 10) 보기
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PLAYING: Mine Rescue (r2-F3OUbUSc) */}
        {phase === 'playing' && activeGame === 'mine' && (
          <div className="mine-playing-wrap">
            <RoyalMineBoard
              mode={mode}
              missionIndex={missionIndex}
              blastTrigger={0}
              onTargetCleared={(_rem, total) => setClearedTiles(total)}
              onMissionComplete={handleMissionComplete}
              onMistake={handleMistake}
              onKingCrushed={handleKingCrushed}
              paused={false}
              victory={false}
            />
            {toast && (
              <div className={`mine-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
          </div>
        )}

        {/* PLAYING: Acid Slime Drain (Bp1Q0aoHcmE) */}
        {phase === 'playing' && activeGame === 'acid' && (
          <div className="mine-playing-wrap">
            <RoyalAcidDrain
              onComplete={handleSubgameComplete}
              onDefeat={handleSubgameDefeat}
              onMistake={handleMistake}
            />
            {toast && (
              <div className={`mine-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
          </div>
        )}

        {/* PLAYING: Monster Hand & Boulder Door (vzHk7GitEOc) */}
        {phase === 'playing' && activeGame === 'monster' && (
          <div className="mine-playing-wrap">
            <RoyalMonsterDoor
              onComplete={handleSubgameComplete}
              onDefeat={handleSubgameDefeat}
              onMistake={handleMistake}
            />
            {toast && (
              <div className={`mine-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
          </div>
        )}

        {/* PLAYING: Royal Army Battle (New Diagonal-Summon Tug-of-War Mode) */}
        {phase === 'playing' && activeGame === 'battle' && (
          <div className="mine-playing-wrap">
            {toast && (
              <div className={`fire-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
            <RoyalArmyBattle
              onComplete={handleSubgameComplete}
              onDefeat={handleSubgameDefeat}
              onMistake={handleMistake}
            />
          </div>
        )}

        {/* PLAYING: Pattern Block Castle Wall Rescue (7th Mode!) */}
        {phase === 'playing' && activeGame === 'pattern' && (
          <div className="mine-playing-wrap">
            {toast && (
              <div className={`fire-toast pattern-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
            <RoyalPatternBlocks
              onComplete={handleSubgameComplete}
              onDefeat={handleSubgameDefeat}
              onMistake={handleMistake}
            />
          </div>
        )}

        {/* PLAYING: Ice Bridge (New Match-Pairs Mode) */}
        {phase === 'playing' && activeGame === 'ice' && (
          <div className="mine-playing-wrap">
            {toast && (
              <div className={`fire-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
            <RoyalIceBridge
              onComplete={handleSubgameComplete}
              onDefeat={handleSubgameDefeat}
              onMistake={handleMistake}
            />
          </div>
        )}

        {/* PLAYING: Fire-Shaft Seal Puzzle */}
        {phase === 'playing' && activeGame === 'quiz' && (
          <div className="mine-playing-wrap">
            {toast && (
              <div className={`fire-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
            <PolygonQuizMode
              onComplete={handleSubgameComplete}
              onDefeat={handleSubgameDefeat}
              onMistake={handleMistake}
            />
          </div>
        )}

        {/* VICTORY SCREEN */}
        {phase === 'victory' && (
          <div className="mine-end-screen">
            <div className="mine-title-hero">
              <img src="/assets/castle-bg.jpg" alt="" className="mine-bg-img" />
              <img src="/assets/king-victory.png" alt="왕 환호" className="end-king-sprite king-sprite-cheer" />
            </div>
            <div className="result-panel">
              <h2>
                {activeGame === 'mine'
                  ? '광산 탈출 성공!'
                  : activeGame === 'acid'
                    ? '산성 슬라임 배출 완료!'
                    : activeGame === 'monster'
                      ? '괴물 손을 물리쳤습니다!'
                      : activeGame === 'ice'
                        ? '얼음 다리 구출 완료!'
                        : activeGame === 'battle'
                          ? '왕국 대결전 대승리!'
                          : activeGame === 'pattern'
                            ? '모양 조각 성벽 완성!'
                            : '불길의 성문 탈출 성공!'}
              </h2>
              <p className="result-sub">다각형 6단원 실력이 한층 더 탄탄해졌어요!</p>
              <div className="result-stats">
                <div>
                  <span>획득 점수</span>
                  <strong>{score.toLocaleString()}점</strong>
                </div>
                <div>
                  <span>실수 횟수</span>
                  <strong>{mistakes}회</strong>
                </div>
              </div>

              {top10Eligible && !hofSavedId && (
                <div className="hof-register-box">
                  <div className="hof-register-title">
                    🎉 명예의 전당 <strong>TOP {top10Rank}</strong> 진입! 닉네임을 남기세요
                  </div>
                  <div className="hof-register-row">
                    <input
                      type="text"
                      className="hof-nick-input"
                      value={nicknameInput}
                      onChange={(e) => setNicknameInput(e.target.value)}
                      placeholder="닉네임 (최대 16자)"
                      maxLength={16}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !hofSubmitting) handleRegisterHallOfFame();
                      }}
                    />
                    <button
                      type="button"
                      className="hof-submit-btn"
                      onClick={handleRegisterHallOfFame}
                      disabled={hofSubmitting}
                    >
                      {hofSubmitting ? '저장 중...' : '🏆 등록'}
                    </button>
                  </div>
                </div>
              )}
              {hofSaveMsg && <div className="hof-saved-msg">{hofSaveMsg}</div>}

              <div className="result-actions">
                <button
                  type="button"
                  className="royal-action-btn"
                  onClick={() => (activeGame === 'mine' ? startMine(mode) : startSubgame(activeGame))}
                >
                  <GameIcon name="battle" size={18} /> 다시 도전하기
                </button>
                <button type="button" className="royal-choice-btn" onClick={() => openHallOfFame(activeGame)}>
                  <GameIcon name="trophy" size={18} /> 명예의 전당
                </button>
                <button type="button" className="royal-choice-btn" onClick={() => setPhase('title')}>
                  <GameIcon name="castle" size={18} /> 다른 모드 선택
                </button>
              </div>
            </div>
          </div>
        )}

        {/* DEFEAT SCREEN */}
        {phase === 'defeat' && (
          <div className="mine-end-screen">
            <div className="mine-title-hero">
              <img src="/assets/mine-bg.jpg" alt="" className="mine-bg-img" />
              {activeGame === 'quiz' ? (
                <div className="defeat-lava-glow" aria-hidden="true" />
              ) : activeGame === 'acid' ? (
                <div className="defeat-acid-glow" aria-hidden="true" />
              ) : activeGame === 'ice' ? (
                <div className="defeat-ice-glow" aria-hidden="true" />
              ) : activeGame === 'battle' ? (
                <div className="defeat-battle-glow" aria-hidden="true" />
              ) : activeGame === 'monster' ? (
                <img src="/assets/monster-hand.png" alt="" className="door-monster-hand" style={{ right: '18px' }} />
              ) : (
                <img src="/assets/drill-wall.png" alt="" className="title-drill-preview" />
              )}
              <img src="/assets/king-panic.png" alt="왕 위기" className="end-king-sprite king-sprite-panic" />
            </div>
            <div className="result-panel">
              <h2>
                {activeGame === 'quiz'
                  ? '앗! 용암이 왕에게 닿았어요!'
                  : activeGame === 'acid'
                    ? '앗! 슬라임이 왕에게 닿았어요!'
                    : activeGame === 'ice'
                      ? '앗! 얼음물이 왕에게 닿았어요!'
                      : activeGame === 'battle'
                        ? '앗! 적군이 왕의 진영까지 침입했어요!'
                        : activeGame === 'monster'
                          ? '앗! 괴물 손에 붙잡혔어요!'
                          : '앗! 드릴 벽이 닿았어요!'}
              </h2>
              <p className="result-sub">
                {activeGame === 'quiz'
                  ? '글자 블록을 빨리 깨서 용암이 난간까지 차오르기 전에 빼내세요!'
                  : activeGame === 'acid'
                    ? '비다각형 타일을 빨리 부숴 하단 배수구로 슬라임을 빼내세요!'
                    : activeGame === 'ice'
                      ? '다각형과 성질 카드를 빨리 짝지어 얼음물을 빼내세요!'
                      : activeGame === 'battle'
                        ? '다각형 대각선을 빠르게 모두 그어 모서리 수만큼 왕의 군대를 출격시키세요!'
                        : activeGame === 'monster'
                          ? '다각형 타일을 빨리 부숴 벽과 왕을 괴물 손으로부터 멀리 밀어내세요!'
                          : '목표 도형 타일을 빠르게 부수면 드릴 벽을 밀어낼 수 있어요.'}
              </p>
              <div className="result-stats">
                <div>
                  <span>획득 점수</span>
                  <strong>{score.toLocaleString()}점</strong>
                </div>
                <div>
                  <span>실수 횟수</span>
                  <strong>{mistakes}회</strong>
                </div>
              </div>

              {top10Eligible && !hofSavedId && (
                <div className="hof-register-box">
                  <div className="hof-register-title">
                    🎉 명예의 전당 <strong>TOP {top10Rank}</strong> 진입! 닉네임을 남기세요
                  </div>
                  <div className="hof-register-row">
                    <input
                      type="text"
                      className="hof-nick-input"
                      value={nicknameInput}
                      onChange={(e) => setNicknameInput(e.target.value)}
                      placeholder="닉네임 (최대 16자)"
                      maxLength={16}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !hofSubmitting) handleRegisterHallOfFame();
                      }}
                    />
                    <button
                      type="button"
                      className="hof-submit-btn"
                      onClick={handleRegisterHallOfFame}
                      disabled={hofSubmitting}
                    >
                      {hofSubmitting ? '저장 중...' : '🏆 등록'}
                    </button>
                  </div>
                </div>
              )}
              {hofSaveMsg && <div className="hof-saved-msg">{hofSaveMsg}</div>}

              <div className="result-actions">
                <button
                  type="button"
                  className="royal-action-btn"
                  onClick={() => (activeGame === 'mine' ? startMine(mode) : startSubgame(activeGame))}
                >
                  <GameIcon name="battle" size={18} /> 바로 재도전
                </button>
                <button type="button" className="royal-choice-btn" onClick={() => openHallOfFame(activeGame)}>
                  <GameIcon name="trophy" size={18} /> 명예의 전당
                </button>
                <button type="button" className="royal-choice-btn" onClick={() => setPhase('title')}>
                  <GameIcon name="castle" size={18} /> 모드 선택
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {hofOpen && (
        <HallOfFameModal
          initialMode={hofMode}
          highlightEntryId={hofHighlightId}
          onClose={() => setHofOpen(false)}
        />
      )}
    </div>
  );
}
