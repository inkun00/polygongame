import { useEffect, useRef, type ReactNode } from 'react';
import { GameIcon } from './GameIcon';
import './BattleResult.css';

type Props = {
  score: number;
  mistakes: number;
} & (
  | { outcome: 'stage'; cleared: number; onContinue: () => void }
  | {
      outcome: 'victory' | 'defeat';
      leaderboard: ReactNode;
      onRetry: () => void;
      onRanking: () => void;
      onHome: () => void;
      coins: number;
      onRecharge: () => void;
    }
);

export function BattleResult(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const win = props.outcome !== 'defeat';
  const title = props.outcome === 'stage' ? '스테이지 승리!' : win ? '대승리!' : '패배';
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={`battle-result ${win ? 'is-victory' : 'is-defeat'}`}
      aria-labelledby="battle-result-title"
      onCancel={(event) => {
        event.preventDefault();
        if (props.outcome === 'stage') props.onContinue();
        else props.onHome();
      }}
    >
      <header className="br-intro">
        <div className="br-scene">
          <img
            src={`/assets/battle-${win ? 'victory' : 'defeat'}.webp`}
            alt={win ? '기사들과 함께 트로피를 들어 올린 왕' : '무너진 성문 앞에서 금이 간 방패를 안은 왕'}
            width="1774"
            height="887"
            draggable={false}
          />
          <div className="br-sparks" aria-hidden="true">
            {Array.from({ length: 12 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: ((i * 17) % 97) + '%',
                  animationDelay: (i % 5) * 0.14 + 's',
                }}
              />
            ))}
          </div>
        </div>
        <div className="br-ribbon">
          <h2 id="battle-result-title">{title}</h2>
        </div>
        <div className="br-caption">
          {props.outcome === 'stage'
            ? `왕국 대결전 · ${props.cleared}단계 돌파`
            : win
              ? '적 성벽을 무너뜨리고 왕국을 지켰어요!'
              : '우리 성벽이 무너졌어요. 다시 도전해 봐요!'}
        </div>
      </header>
      <div className="result-panel">
        <div className="result-stats">
          <div>
            <span>획득 점수</span>
            <strong>{props.score.toLocaleString('ko-KR')}점</strong>
          </div>
          <div>
            <span>실수 횟수</span>
            <strong>{props.mistakes}회</strong>
          </div>
        </div>
        {props.outcome !== 'stage' && props.leaderboard}
        <div className="result-actions">
          {props.outcome === 'stage' ? (
            <button className="royal-action-btn" onClick={props.onContinue}>
              <GameIcon name="battle" size={21} /> 다음 스테이지
            </button>
          ) : (
            <>
              <button className="royal-action-btn" onClick={props.onRetry}>
                <GameIcon name="battle" size={21} /> {win ? '다시 도전하기' : '바로 재도전'}
              </button>
              <button className="royal-choice-btn" onClick={props.onRanking}>
                <GameIcon name="trophy" size={17} /> 명예의 전당
              </button>
              <button className="royal-choice-btn" onClick={props.onHome}>
                <GameIcon name="castle" size={17} /> 모드 선택
              </button>
            </>
          )}
        </div>
        {props.outcome !== 'stage' && (
          <button className="br-coins" onClick={props.onRecharge}>
            보유 코인 {props.coins}개　＋ 충전
          </button>
        )}
      </div>
    </dialog>
  );
}
