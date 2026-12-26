import { useCallback, useEffect, useRef, useState } from 'react';
import { GameIcon } from './components/GameIcon';
import { BattleResult } from './components/BattleResult';
import { Charge } from './charge/Charge';
import { loadSet, readWallet, spend, subscribe, type Wallet } from './charge/wallet';
import { HallOfFameModal } from './components/HallOfFameModal';
import { ModeIntroPopup } from './components/ModeIntroPopup';
import { ParticleCanvas, type ParticleCanvasHandle } from './components/ParticleCanvas';
import { PolygonQuizMode } from './components/PolygonQuizMode';
import { RoyalAcidDrain } from './components/RoyalAcidDrain';
import { RoyalArmyBattle } from './components/RoyalArmyBattle';
import { RoyalIceBridge } from './components/RoyalIceBridge';
import { RoyalMonsterDoor } from './components/RoyalMonsterDoor';
import { RoyalPatternBlocks } from './components/RoyalPatternBlocks';
import { sound } from './game/audio';
import { GamePauseContext } from './game/useGamePaused';
import {
  checkTop10Qualification,
  isValidNickname,
  NICKNAME_HINT,
  NICKNAME_MAX_LENGTH,
  submitHallOfFameEntry,
  type HallOfFameMode,
} from './game/supabase';
import type { GamePhase } from './game/types';

type ActiveGame = Exclude<HallOfFameMode, 'mine'>;

export default function App() {
  const [wallet,setWallet]=useState<Wallet|null>(()=>{try{return readWallet();}catch{return null;}});
  const [charging,setCharging]=useState(false);
  const [coinError,setCoinError]=useState(false);
  const starting=useRef(false);
  useEffect(()=>subscribe(()=>{
    try{setWallet(readWallet());}catch{setCoinError(true);}
  }),[]);
  async function recharge(){
    try{
      setWallet(await loadSet());
      setCharging(true);
    }catch{setCoinError(true);}
  }
  const [phase, setPhase] = useState<GamePhase>('title');
  const [activeGame, setActiveGame] = useState<ActiveGame>('acid');
  const [score, setScore] = useState(0);
  const [mistakes, setMistakes] = useState(0);
  const [toast, setToast] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const [muted, setMuted] = useState(false);
  const [introPending, setIntroPending] = useState(false);

  // Hall of Fame (TOP 10) state
  const [hofOpen, setHofOpen] = useState(false);
  const [hofMode, setHofMode] = useState<HallOfFameMode>('acid');
  const [hofHighlightId, setHofHighlightId] = useState<string | null>(null);
  const [top10Eligible, setTop10Eligible] = useState(false);
  const [top10Rank, setTop10Rank] = useState(0);
  const [nicknameInput, setNicknameInput] = useState('');
  const [hofSubmitting, setHofSubmitting] = useState(false);
  const [hofSavedId, setHofSavedId] = useState<string | null>(null);
  const [hofSaveMsg, setHofSaveMsg] = useState<string | null>(null);

  const particlesRef = useRef<ParticleCanvasHandle | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const roundRef = useRef(0);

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
  }, [phase, activeGame]);

  const resetHofPrompt = () => {
    roundRef.current += 1;
    setNicknameInput('');
    setHofSubmitting(false);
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
    const round = roundRef.current;
    checkTop10Qualification(gameMode, finalScore, finalMistakes).then((res) => {
      if (round === roundRef.current && res.qualifies) {
        setTop10Eligible(true);
        setTop10Rank(res.predictedRank);
      }
    });
  }, []);

  const handleRegisterHallOfFame = async () => {
    if (hofSubmitting || hofSavedId) return;
    const round = roundRef.current;
    const clean = nicknameInput.normalize('NFC');
    if (!isValidNickname(clean)) {
      sound.playError();
      setHofSaveMsg(NICKNAME_HINT);
      return;
    }
    setHofSubmitting(true);
    setHofSaveMsg(null);
    try {
      const res = await submitHallOfFameEntry({
        mode: activeGame, nickname: clean, score, mistakes, cleared: phase === 'victory',
      });
      if (round !== roundRef.current) return;
      setHofSavedId(res.saved.id);
      setHofHighlightId(res.saved.id);
      setTop10Eligible(false);
      sound.playVictory();
      setHofSaveMsg(res.source === 'local'
        ? '기록을 이 기기에만 저장했어요. 온라인 순위에는 반영되지 않았어요.'
        : `'${res.saved.nickname}' 기록이 명예의 전당에 등록되었습니다!`);
    } catch {
      if (round === roundRef.current) setHofSaveMsg('저장하지 못했어요. 연결과 저장 공간을 확인한 뒤 다시 시도하세요.');
    } finally {
      if (round === roundRef.current) setHofSubmitting(false);
    }
  };

  const openHallOfFame = (targetMode?: HallOfFameMode) => {
    sound.playClick();
    setHofMode(targetMode ?? activeGame);
    setHofOpen(true);
  };

  const startSubgame = (game: ActiveGame) => {
    sound.unlock();
    sound.playClick();
    if (!wallet?.balance) { void recharge(); return; }
    resetHofPrompt();
    setActiveGame(game);
    setScore(0);
    setMistakes(0);
    setIntroPending(true);
    setPhase('playing');
  };

  const home = () => {
    roundRef.current++;
    setPhase('title');
    setIntroPending(false);
  };
  async function begin(){
    if(starting.current)return;
    const round=roundRef.current;
    starting.current=true;
    try{
      // Battle has a free lobby and charges on solo or confirmed PvP start.
      const ok=activeGame==='battle'?readWallet().balance>0:await spend(1,()=>round===roundRef.current);
      if(round!==roundRef.current)return;
      if(ok)setIntroPending(false);
      else void recharge();
    }catch{setCoinError(true);}
    finally{starting.current=false;}
  }

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    sound.muted = next;
    if (!next) sound.playClick();
  };

  const handleMistake = useCallback((reason: string, feedback: 'toast' | 'inline' = 'toast') => {
    setMistakes((m) => m + 1);
    if (feedback === 'toast') showToast(`⚠️ ${reason}`, 'err');
    else setToast(null);
  }, [showToast]);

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

  const hallOfFamePrompt = (
    <>
      {top10Eligible && !hofSavedId && (
        <div className="hof-register-box">
          <div className="hof-register-title">
            🎉 명예의 전당 <strong>TOP {top10Rank}</strong> 진입! 닉네임을 남기세요
          </div>
          <div className="hof-register-row">
            <input
              type="text"
              className="hof-nick-input"
              aria-label="닉네임"
              placeholder={`한글 1~${NICKNAME_MAX_LENGTH}자`}
              maxLength={NICKNAME_MAX_LENGTH}
              value={nicknameInput}
              disabled={hofSubmitting}
              onChange={(e) => {
                setNicknameInput(e.target.value);
                setHofSaveMsg(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  handleRegisterHallOfFame();
                }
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
      {hofSaveMsg && (
        <div className={`hof-saved-msg${hofSavedId ? '' : ' is-error'}`} role="status">
          {hofSaveMsg}
        </div>
      )}
    </>
  );

  return (
    <div className="app-backdrop">
      <ParticleCanvas ref={particlesRef} />

      <GamePauseContext.Provider value={hofOpen||charging}>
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
          <button type="button" className="util-btn" onClick={home} title="처음 화면">
            <GameIcon name="castle" size={20} alt="처음 화면" />
          </button>
          {(phase!=='playing'||introPending)&&<button type="button" className="coin-open" onClick={recharge} aria-label={`코인 ${wallet?.balance??0}개 충전하기`}>
            <span className="coin-balance">{wallet?.balance??0}</span> 충전 +
          </button>}
          <div className="util-right">
            <button
              type="button"
              className="util-btn util-btn--hof"
              onClick={() => openHallOfFame(phase === 'title' ? 'acid' : activeGame)}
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
              <img src="/assets/title-kingdom-peril.webp" alt="위기에 처한 다각형 왕국" className="mine-bg-img" />
              <img src="/assets/king-panic.webp" alt="왕" className="title-king-preview king-sprite-panic" />
            </div>
            <div className="mine-title-body">
              <h1 className="game-title">다각형 왕국 구출작전</h1>

              <div className="mode-cards">
                <div className="mode-row-2">
                  <button type="button" className="mode-btn mode-acid is-clean-menu" onClick={() => startSubgame('acid')}>
                    <strong><GameIcon name="acid" size={24} /> 슬라임 배수</strong>
                  </button>
                  <button type="button" className="mode-btn mode-monster is-clean-menu" onClick={() => startSubgame('monster')}>
                    <strong><GameIcon name="monster" size={24} /> 문지기 구출</strong>
                  </button>
                </div>

                <div className="mode-row-2">
                  <button type="button" className="mode-btn mode-quiz is-clean-menu" onClick={() => startSubgame('quiz')}>
                    <strong><GameIcon name="quiz" size={24} /> 불길의 성문</strong>
                  </button>
                  <button type="button" className="mode-btn mode-ice is-clean-menu" onClick={() => startSubgame('ice')}>
                    <strong><GameIcon name="ice" size={24} /> 얼음 다리</strong>
                  </button>
                </div>

                <div className="mode-row-2">
                  <button type="button" className="mode-btn mode-battle is-clean-menu" onClick={() => startSubgame('battle')}>
                    <strong><GameIcon name="battle" size={24} /> 왕국 대결전</strong>
                  </button>
                  <button type="button" className="mode-btn mode-pattern is-clean-menu" onClick={() => startSubgame('pattern')}>
                    <strong><GameIcon name="pattern" size={24} /> 모양 조각 성벽</strong>
                  </button>
                </div>

                <button type="button" className="hof-hub-btn" onClick={() => openHallOfFame('acid')}>
                  <GameIcon name="trophy" size={20} /> 모드별 명예의 전당 (TOP 10) 보기
                </button>
              </div>
            </div>
          </div>
        )}

        {/* PLAYING: Start Guide Intro Popup (pauses game until user clicks 작전 시작!) */}
        {phase === 'playing' && introPending && (
          <ModeIntroPopup
            mode={activeGame}
            onStart={begin}
            onBack={home}
          />
        )}

        {/* PLAYING: Acid Slime Drain (Bp1Q0aoHcmE) */}
        {phase === 'playing' && !introPending && activeGame === 'acid' && (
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
        {phase === 'playing' && !introPending && activeGame === 'monster' && (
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
        {phase === 'playing' && !introPending && activeGame === 'battle' && (
          <div className="mine-playing-wrap">
            {toast && (
              <div className={`fire-toast ${toast.type === 'ok' ? 'is-ok' : 'is-err'}`} role="status">
                {toast.text}
              </div>
            )}
            <RoyalArmyBattle
              balance={wallet?.balance??0}
              onNeedCoins={recharge}
              onStorageError={()=>setCoinError(true)}
              onComplete={handleSubgameComplete}
              onDefeat={handleSubgameDefeat}
              onMistake={handleMistake}
            />
          </div>
        )}

        {/* PLAYING: Pattern Block Castle Wall Rescue (7th Mode!) */}
        {phase === 'playing' && !introPending && activeGame === 'pattern' && (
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
        {phase === 'playing' && !introPending && activeGame === 'ice' && (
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
        {phase === 'playing' && !introPending && activeGame === 'quiz' && (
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

        {activeGame === 'battle' && (phase === 'victory' || phase === 'defeat') && (
          <BattleResult
            outcome={phase}
            score={score}
            mistakes={mistakes}
            leaderboard={hallOfFamePrompt}
            onRetry={() => startSubgame('battle')}
            onRanking={() => openHallOfFame('battle')}
            onHome={home}
            coins={wallet?.balance ?? 0}
            onRecharge={recharge}
          />
        )}

        {/* VICTORY SCREEN */}
        {phase === 'victory' && activeGame !== 'battle' && (
          <div className="mine-end-screen">
            <div className="mine-title-hero">
              <img src="/assets/castle-bg.webp" alt="" className="mine-bg-img" />
              <img src="/assets/king-victory.webp" alt="왕 환호" className="end-king-sprite king-sprite-cheer" />
            </div>
            <div className="result-panel">
              <h2>
                {activeGame === 'acid'
                  ? '산성 슬라임 배출 완료!'
                  : activeGame === 'monster'
                    ? '괴물 손을 물리쳤습니다!'
                    : activeGame === 'ice'
                      ? '얼음 다리 구출 완료!'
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

              {hallOfFamePrompt}

              <div className="result-actions">
                <button
                  type="button"
                  className="royal-action-btn"
                  onClick={() => startSubgame(activeGame)}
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
        {phase === 'defeat' && activeGame !== 'battle' && (
          <div className="mine-end-screen">
            <div className="mine-title-hero">
              <img src="/assets/mine-bg.webp" alt="" className="mine-bg-img" />
              {activeGame === 'monster' ? (
                <div
                  className="end-monster-grab-sprite"
                  role="img"
                  aria-label="괴물 손에 붙잡혀 발버둥 치는 왕"
                />
              ) : (
                <>
                  {activeGame === 'quiz' ? (
                    <div className="defeat-lava-glow" aria-hidden="true" />
                  ) : activeGame === 'acid' ? (
                    <div className="defeat-acid-glow" aria-hidden="true" />
                  ) : activeGame === 'ice' ? (
                    <div className="defeat-ice-glow" aria-hidden="true" />
                  ) : (
                    <img src="/assets/siege-ram-pillar.webp" alt="" className="end-ram-preview" />
                  )}
                  <img src="/assets/king-panic.webp" alt="왕 위기" className="end-king-sprite king-sprite-panic" />
                </>
              )}
            </div>
            <div className="result-panel">
              <h2>
                {activeGame === 'quiz'
                  ? '앗! 용암이 왕에게 닿았어요!'
                  : activeGame === 'acid'
                    ? '앗! 슬라임이 왕에게 닿았어요!'
                    : activeGame === 'ice'
                      ? '앗! 얼음물이 왕에게 닿았어요!'
                      : activeGame === 'monster'
                        ? '앗! 괴물 손에 붙잡혔어요!'
                        : '앗! 공성 기둥이 왕에게 닿았어요!'}
              </h2>
              <p className="result-sub">
                {activeGame === 'quiz'
                  ? '글자 블록을 빨리 깨서 용암이 난간까지 차오르기 전에 빼내세요!'
                  : activeGame === 'acid'
                    ? '위에 표시된 조건에 맞는 도형을 골라 슬라임이 빠질 길을 만드세요!'
                    : activeGame === 'ice'
                      ? '다각형과 성질 카드를 빨리 짝지어 얼음물을 빼내세요!'
                      : activeGame === 'monster'
                        ? '목표에 맞는 타일을 부숴 왕을 괴물 손에서 멀리 밀어내세요!'
                        : '조각을 돌려 빈칸에 맞춰 보세요. 테두리 안을 모두 채우면 성벽이 완성돼요!'}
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

              {hallOfFamePrompt}

              <div className="result-actions">
                <button
                  type="button"
                  className="royal-action-btn"
                  onClick={() => startSubgame(activeGame)}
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

      </GamePauseContext.Provider>
      {charging&&wallet&&<Charge wallet={wallet} close={()=>setCharging(false)}/>}
      {coinError&&<div className="coin-error" role="alert">코인을 저장하지 못했어요. 최신 브라우저에서 사이트 저장을 허용해 주세요.
        <button onClick={()=>setCoinError(false)}>닫기</button></div>}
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
