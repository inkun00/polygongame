import { useEffect, useRef, useState } from 'react';
import type { RecruitActivity, RecruitFigure } from '../game/battleCards';
import { CLASS_STATS, type UnitClass } from '../game/battleRules';
import { GameIcon } from './GameIcon';
import './BattleRecruitActivity.css';

type SubmitAnswer = (answer: number[]) => void;
type ActivityProps<Kind extends RecruitActivity['kind']> = {
  activity: Extract<RecruitActivity, { kind: Kind }>;
  onSubmit: SubmitAnswer;
};

function Figure({ figure }: { figure: RecruitFigure }) {
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true" focusable="false" className="battle-activity-figure-svg">
      {figure.path ? <path d={figure.path} data-closed={/z\s*$/i.test(figure.path)} /> : (
        <polygon points={figure.points.map(point => point.join(',')).join(' ')} />
      )}
    </svg>
  );
}

function ActivityActions({ canSubmit, canReset, onConfirm, onReset, onUndo, revealConfirm = false }: {
  canSubmit: boolean;
  canReset: boolean;
  onConfirm: () => void;
  onReset: () => void;
  onUndo?: () => void;
  revealConfirm?: boolean;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (canSubmit && revealConfirm) confirmRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [canSubmit, revealConfirm]);

  return (
    <div className="battle-activity-actions">
      {onUndo && <button type="button" data-activity-undo disabled={!canReset} onClick={onUndo}>되돌리기</button>}
      <button type="button" data-activity-reset disabled={!canReset} onClick={onReset}>다시 하기</button>
      <button type="button" ref={confirmRef} data-activity-submit disabled={!canSubmit} onClick={onConfirm}>확인</button>
    </div>
  );
}

function SortActivity({ activity, onSubmit }: ActivityProps<'sort'>) {
  const [picked, setPicked] = useState<number[]>([]);

  return (
    <div className="battle-activity-input">
      <div className="battle-activity-figures" role="group" aria-label="고를 도형">
        {activity.figures.map((figure, index) => (
          <button type="button" key={index} className="battle-activity-figure"
            data-figure-index={index}
            aria-pressed={picked.includes(index)}
            onClick={() => setPicked(previous => previous.includes(index)
              ? previous.filter(item => item !== index)
              : [...previous, index])}>
            <Figure figure={figure} />
            <span>{figure.label}</span>
          </button>
        ))}
      </div>
      <ActivityActions canSubmit={picked.length > 0} canReset={picked.length > 0}
        onConfirm={() => onSubmit(picked)} onReset={() => setPicked([])} />
    </div>
  );
}

function OutlineActivity({ activity, onSubmit }: ActivityProps<'outline'>) {
  const [trail, setTrail] = useState<number[]>([]);
  const [feedback, setFeedback] = useState('');
  const closed = trail.length === activity.sides + 1;
  const used = closed ? trail.length - 1 : trail.length;

  function choosePoint(index: number) {
    if (closed) return;
    if (trail.includes(index)) {
      if (index === trail[0] && trail.length === activity.sides) {
        setTrail([...trail, index]);
        setFeedback('도형을 닫았어요. 모양을 살펴보고 확인을 누르세요.');
        return;
      }
      setFeedback(index === trail[0]
        ? `점 ${activity.sides}개를 이은 뒤 처음 점을 다시 누르세요.`
        : '이미 이은 점이에요. 새 점을 눌러 보세요.');
      return;
    }
    if (trail.length === activity.sides) {
      setFeedback('처음 점으로 돌아가 도형을 닫으세요.');
      return;
    }
    setTrail([...trail, index]);
    setFeedback('');
  }

  return (
    <div className="battle-activity-input battle-activity-outline">
      <div className="battle-activity-board" role="group" aria-label="도형 꼭짓점 판">
        <svg viewBox="-0.5 -0.5 4 4" aria-hidden="true" focusable="false">
          {trail.length > 1 && <polyline className={closed ? 'is-closed' : ''}
            points={trail.map(index => activity.points[index].join(',')).join(' ')} />}
        </svg>
        {activity.points.map(([x, y], index) => {
          const anchor = activity.anchors.includes(index);
          const start = trail[0] === index;
          return (
            <button type="button" key={index} data-point-index={index} data-anchor={anchor}
              className={`battle-activity-point${anchor ? ' is-anchor' : ''}${start ? ' is-start' : ''}`}
              aria-label={`${y + 1}행 ${x + 1}열 점${anchor ? ', 포함할 점' : ''}${start ? ', 시작점' : ''}`}
              aria-pressed={trail.includes(index)} aria-disabled={closed}
              onClick={() => choosePoint(index)} />
          );
        })}
      </div>
      <div className="battle-activity-outline-info">
        <p className="battle-activity-instruction">{used} / {activity.sides}점{closed ? ' · 닫힘' : ''}</p>
        <p className="battle-activity-feedback" role="status">{feedback || '점을 차례대로 누르고 처음 점으로 돌아오세요.'}</p>
        <ActivityActions canSubmit={closed} canReset={trail.length > 0} revealConfirm onConfirm={() => onSubmit(trail)}
          onReset={() => { setTrail([]); setFeedback(''); }}
          onUndo={() => { setTrail(trail.slice(0, -1)); setFeedback(''); }} />
      </div>
    </div>
  );
}

function MatchActivity({ activity, onSubmit }: ActivityProps<'match'>) {
  const [matches, setMatches] = useState(() => activity.figures.map(() => -1));
  const [activeFigure, setActiveFigure] = useState<number | null>(null);

  function assignChoice(choice: number) {
    if (activeFigure === null) return;
    // Moving a description to a different figure frees its previous pairing.
    const next = matches.map((match, index) => index === activeFigure ? choice : match === choice ? -1 : match);
    setMatches(next);
    const unpaired = next.indexOf(-1);
    setActiveFigure(unpaired === -1 ? activeFigure : unpaired);
  }

  return (
    <div className="battle-activity-input">
      <div className="battle-activity-figures" role="group" aria-label="성질과 연결할 도형">
        {activity.figures.map((figure, index) => {
          const match = matches[index];
          return (
            <button type="button" key={index} className="battle-activity-figure"
              data-figure-index={index} aria-pressed={activeFigure === index}
              aria-label={`${figure.label}${match >= 0 ? `, ${match + 1}번 성질과 연결됨` : ''}`}
              onClick={() => setActiveFigure(index)}>
              <Figure figure={figure} />
              <span>{figure.label}</span>
              {match >= 0 && <span className="battle-activity-pair" aria-hidden="true">{match + 1}</span>}
            </button>
          );
        })}
      </div>
      <div className="battle-activity-choices" role="group" aria-label="연결할 도형의 성질">
        {activity.choices.map((choice, index) => {
          const matchedFigure = matches.indexOf(index);
          return (
            <button type="button" key={index} data-choice-index={index} disabled={activeFigure === null}
              aria-label={`${index + 1}번. ${choice}${matchedFigure >= 0 ? `, ${activity.figures[matchedFigure].label}와 연결됨` : ''}`}
              onClick={() => assignChoice(index)}>
              <span aria-hidden="true" className="battle-activity-choice-number">{index + 1}</span>
              <span>{choice}</span>
              {matchedFigure >= 0 && <span aria-hidden="true" className="battle-activity-choice-pair">✓</span>}
            </button>
          );
        })}
      </div>
      <span className="battle-activity-announcement" role="status">{activeFigure !== null && `${activity.figures[activeFigure].label}의 성질을 고르세요.`}</span>
      <ActivityActions canSubmit={matches.every(choice => choice >= 0)} canReset={activeFigure !== null} revealConfirm
        onConfirm={() => onSubmit(matches)}
        onReset={() => { setMatches(activity.figures.map(() => -1)); setActiveFigure(null); }} />
    </div>
  );
}

export function BattleRecruitActivity({ activity, unitClass, summonCount, onSubmit, status }: {
  activity: RecruitActivity;
  unitClass: UnitClass;
  summonCount: number;
  onSubmit: SubmitAnswer;
  status?: string;
}) {
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (status) statusRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [status]);

  return (
    <div className="battle-recruit-activity" data-activity={activity.kind}>
      <div className="battle-activity-intro">
        <p className="battle-activity-prompt">{activity.prompt}</p>
        <span className="battle-activity-summon"><GameIcon name={unitClass} size={19} /> {CLASS_STATS[unitClass].label} +{summonCount}</span>
      </div>
      {activity.kind === 'sort' && <SortActivity activity={activity} onSubmit={onSubmit} />}
      {activity.kind === 'outline' && <OutlineActivity activity={activity} onSubmit={onSubmit} />}
      {activity.kind === 'match' && <MatchActivity activity={activity} onSubmit={onSubmit} />}
      <p className="battle-activity-result" ref={statusRef} role="status">{status}</p>
    </div>
  );
}
