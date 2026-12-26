import { useEffect, useRef, useState } from 'react';
import { names } from '../charge/questions';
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

function MeasureActivity({ activity, onSubmit }: ActivityProps<'order' | 'pair'>) {
  const [picked, setPicked] = useState<number[]>([]);
  const limit = activity.kind === 'order' ? 3 : 2;
  const metric = activity.kind === 'order' ? activity.metric : 'perimeter';
  return (
    <div className="battle-activity-input">
      <div className="battle-activity-figures">
        {activity.figures.map((figure, index) => {
          const rank = picked.indexOf(index);
          const label = metric === 'diagonals' ? figure.label : metric === 'side'
            ? `둘레 ${figure.points.length * figure.length}cm` : `한 변 ${figure.length}cm`;
          return (
            <button type="button" key={index} data-figure-index={index} className="battle-activity-figure"
              aria-pressed={rank >= 0} aria-label={`${figure.points.length}각형, ${label}${rank >= 0 ? ', 선택 ' + (rank + 1) : ''}`}
              onClick={() => setPicked(rank >= 0 ? picked.filter(i => i !== index) :
                [...picked.slice(0, limit - 1), index])}>
              <Figure figure={figure} />
              <span className="battle-measure-name">정{names[figure.points.length]}</span>
              <span>{label}</span>
              {rank >= 0 && <b className="battle-activity-pair">{activity.kind === 'order' ? rank + 1 : '✓'}</b>}
            </button>
          );
        })}
      </div>
      <ActivityActions canSubmit={picked.length === limit} canReset={picked.length > 0}
        onConfirm={() => onSubmit(picked)} onReset={() => setPicked([])} onUndo={() => setPicked(picked.slice(0,-1))} />
    </div>
  );
}

function AuditActivity({ activity, onSubmit }: ActivityProps<'audit'>) {
  const [picked, setPicked] = useState<number | null>(null);
  return (
    <div className="battle-activity-input">
      <div className="battle-audit">
        <Figure figure={activity.figure} />
        <div className="battle-activity-input">
          {activity.choices.map((choice, i) => (
            <button key={i} type="button" aria-pressed={picked === i} data-record={i}
              onClick={() => setPicked(picked === i ? null : i)}>
              <b>{i + 1}</b> {choice}
            </button>
          ))}
        </div>
      </div>
      <ActivityActions canSubmit={picked !== null} canReset={picked !== null}
        onConfirm={() => picked !== null && onSubmit([picked])} onReset={() => setPicked(null)} />
    </div>
  );
}

function SplitActivity({ activity, onSubmit }: ActivityProps<'split'>) {
  const [ends, setEnds] = useState<number[]>([]);
  const vertices = Array.from({ length: activity.sides }, (_, i) => {
    const angle = 2 * Math.PI * i / activity.sides - Math.PI / 2;
    return [50 + 39 * Math.cos(angle), 50 + 39 * Math.sin(angle)];
  });
  const [a, b] = ends;
  return (
    <div className="battle-activity-input battle-activity-outline">
      <div className="battle-cut-board" role="group" aria-label="나누는 선의 두 끝점">
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <polygon points={vertices.map(p => p.join(',')).join(' ')} fill="#27799a55" stroke="#90dcff" strokeWidth="1.6" />
          {ends.length === 2 && <line x1={vertices[a][0]} y1={vertices[a][1]} x2={vertices[b][0]} y2={vertices[b][1]}
            stroke="#ffcf6a" strokeWidth="2.3" />}
        </svg>
        {vertices.map(([x, y], i) => (
          <button type="button" key={i} data-vertex={i} data-anchor={i === activity.anchor}
            style={{left: x + '%', top: y + '%'}} aria-label={`${i + 1}번 꼭짓점${i === activity.anchor ? ' 필수' : ''}`}
            aria-pressed={ends.includes(i)}
            onClick={() => setEnds(ends.includes(i) ? ends.filter(end => end !== i) : [...ends.slice(0,1), i])}>
            {i + 1}
          </button>
        ))}
      </div>
      <div className="battle-activity-outline-info">
        <p className="battle-activity-instruction">{ends.length === 2 ? `${a+1}번 ↔ ${b+1}번` :
          activity.anchor !== undefined ? `${activity.anchor+1}번 점을 꼭 이어요.` : '두 점을 눌러 이어요.'}</p>
        <ActivityActions canSubmit={ends.length === 2} canReset={ends.length > 0}
          onConfirm={() => onSubmit(ends)} onReset={() => setEnds([])} onUndo={() => setEnds(ends.slice(0,-1))} />
      </div>
    </div>
  );
}

function GridActivity({ activity, onSubmit }: ActivityProps<'mirror' | 'mosaic'>) {
  const [history, setHistory] = useState<number[][]>([[]]);
  const picked = history[history.length - 1];
  const mirror = activity.kind === 'mirror';
  const count = mirror ? activity.source.length : activity.count;
  const axis = mirror ? (activity.vertical ? 'vertical' : 'horizontal') : undefined;
  return (
    <div className="battle-activity-input battle-activity-outline">
      <div className="battle-square-board" data-axis={axis} role="group" aria-label="네 줄 네 칸 색칠판">
        {Array.from({length: 16}, (_, i) => {
          const locked = mirror && (activity.vertical ? i % 4 < 2 : i < 8);
          const blue = mirror && activity.source.includes(i);
          const filled = picked.includes(i);
          const fence = !mirror && filled ? {
            borderTopColor: picked.includes(i-4) ? 'transparent' : undefined,
            borderBottomColor: picked.includes(i+4) ? 'transparent' : undefined,
            borderLeftColor: i%4 && picked.includes(i-1) ? 'transparent' : undefined,
            borderRightColor: i%4 !== 3 && picked.includes(i+1) ? 'transparent' : undefined,
          } : undefined;
          return (
            <button type="button" key={i} data-cell={i} data-source={blue} disabled={locked}
              aria-label={`${Math.floor(i/4)+1}행 ${i%4+1}열${blue ? ' 파란 칸' : ''}`}
              style={fence} aria-pressed={filled} onClick={() => {
                const next = picked.includes(i) ? picked.filter(cell => cell !== i) : [...picked, i];
                setHistory([...history.slice(-31), next]);
              }} />
          );
        })}
      </div>
      <div className="battle-activity-outline-info">
        <p className="battle-activity-instruction">{picked.length} / {count}칸</p>
        <p className="battle-activity-feedback">{picked.length > count
          ? `칠한 칸을 다시 눌러 ${picked.length - count}칸을 지워요.`
          : mirror ? '점선에서 같은 거리의 칸을 칠해요.' : '금색 선 한 칸은 1m예요. 안쪽의 금색 선도 세어요.'}</p>
        <ActivityActions canSubmit={picked.length === count}
          canReset={history.length > 1} onConfirm={() => onSubmit(picked)}
          onReset={() => setHistory([[]])} onUndo={() => setHistory(history.slice(0,-1))} />
      </div>
    </div>
  );
}

export function BattleRecruitActivity({ activity, unitClass, summonCount, onSubmit, onEdit, status }: {
  activity: RecruitActivity;
  unitClass: UnitClass;
  summonCount: number;
  onSubmit: SubmitAnswer;
  status?: string;
  onEdit: () => void;
}) {
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (status) statusRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [status]);

  return (
    <div className="battle-recruit-activity" data-activity={activity.kind}
      onClickCapture={event => {
        if (status && (event.target as Element).closest('button:not([data-activity-submit])')) onEdit();
      }}>
      <div className="battle-activity-intro">
        <p className="battle-activity-prompt">{activity.prompt}</p>
        <span className="battle-activity-summon"><GameIcon name={unitClass} size={19} /> {CLASS_STATS[unitClass].label} +{summonCount}</span>
      </div>
      {activity.kind === 'split' && <SplitActivity activity={activity} onSubmit={onSubmit} />}
      {(activity.kind === 'order' || activity.kind === 'pair') && <MeasureActivity activity={activity} onSubmit={onSubmit} />}
      {(activity.kind === 'mirror' || activity.kind === 'mosaic') && <GridActivity activity={activity} onSubmit={onSubmit} />}
      {activity.kind === 'audit' && <AuditActivity activity={activity} onSubmit={onSubmit} />}
      {activity.kind === 'sort' && <SortActivity activity={activity} onSubmit={onSubmit} />}
      {activity.kind === 'outline' && <OutlineActivity activity={activity} onSubmit={onSubmit} />}
      {activity.kind === 'match' && <MatchActivity activity={activity} onSubmit={onSubmit} />}
      <p className="battle-activity-result" ref={statusRef} role="status">{status}</p>
    </div>
  );
}
