import { useEffect, useRef, useState } from 'react';
import { byId } from './bank';
import { edgeKey, type Question, type Figure } from './questions';
import { grid, rotate, flip, shift, fits, indices, type Piece, type Edge } from './geometry';
import { loadSet, submit, type Wallet } from './wallet';
import './charge.css';

const colors = ['#7bcff4', '#ffbe62', '#82dbae', '#ff9285', '#c4a6f5', '#ffe47a', '#6fdae5'];
const labels = '가나다라마바사';
const kinds = {
  short: '단답형',
  choice: '객관식',
  loop: '다각형 그리기',
  lines: '대각선 긋기',
  points: '점 찍기',
  match: '선 잇기',
  tiles: '조각 맞추기',
};
function Shape({ f }: { f: Figure }) {
  const p = f.outline;
  return (
    <svg viewBox="-.45 -.45 6.9 6.9" className="cg-figure" aria-label="문제 도형">
      <g stroke="#244367" strokeWidth=".105" strokeLinejoin="round" fill="#a5e1fa">
        {f.pieces ? (
          f.pieces.map((v, i) => <polygon key={i} points={v.join(' ')} fill={colors[i]} />)
        ) : f.style === 'curve' ? (
          <path d={'M' + p.slice(1).join(' L') + ' Q 3 -2 ' + p[1] + 'Z'} />
        ) : f.style === 'open' ? (
          <polyline points={p.join(' ')} fill="none" />
        ) : (
          <polygon points={p.join(' ')} />
        )}
        {f.strokes?.map(([a, b], i) => (
          <line key={i} x1={p[a][0]} y1={p[a][1]} x2={p[b][0]} y2={p[b][1]} stroke="#df352e" strokeWidth=".19" />
        ))}
      </g>
    </svg>
  );
}

type DrawQ = Exclude<Question, { kind: 'short' | 'choice' }>;
function PiecePreview({ piece, index }: { piece: Piece; index: number }) {
  const size = Math.max(...piece.flat());
  return (
    <svg viewBox={`-.45 -.45 ${size + 0.9} ${size + 0.9}`}>
      <polygon points={piece.join(' ')} fill={colors[index]} stroke="#25365a" strokeWidth=".09" />
      {indices(size + 1).map((x) =>
        indices(size + 1).map((y) => <circle key={x + '-' + y} cx={x} cy={y} r=".065" fill="#456079" />)
      )}
      <circle cx="0" cy="0" r=".24" fill="#ffbe26" stroke="#382613" strokeWidth=".075" />
    </svg>
  );
}
type Draft = { dots: number[]; edges: Edge[]; placed: Piece[]; used: number[]; pending?: number };
const blank = (): Draft => ({ dots: [], edges: [], placed: [], used: [] });
function Drawing({ q, change }: { q: DrawQ; change: (answer: unknown) => void }) {
  const [history, setHistory] = useState<Draft[]>([blank()]);
  const [idx, select] = useState(0);
  const [piece, setPiece] = useState<Piece>(q.kind === 'tiles' ? q.pieces[0] : []);
  const [notice, say] = useState('');
  const d = history[history.length - 1];
  const points = q.kind === 'loop' || q.kind === 'tiles' ? grid : q.board;
  const closed = q.kind === 'loop' && d.dots.length > 1 && d.dots[0] === d.dots[d.dots.length - 1];
  const save = (next: Draft, stack = [...history, next]) => {
    setHistory(stack);
    say('');
    change(q.kind === 'tiles' ? next.placed : q.kind === 'loop' || q.kind === 'points' ? next.dots : next.edges);
    if (q.kind === 'tiles' && next.used.join() !== d.used.join()) {
      const i = q.pieces.findIndex((_, j) => !next.used.includes(j));
      select(i);
      setPiece(q.pieces[i] ?? []);
    }
  };
  function press(i: number) {
    if (q.kind === 'tiles') {
      if (!piece.length) return;
      const moved = shift(piece, ...grid[i]);
      if (!fits(d.placed, moved, q.targets))
        return say('겹치거나 틀에서 벗어나요. 금색 점이나 방향을 바꿔 보세요.');
      save({ ...d, placed: [...d.placed, moved], used: [...d.used, idx] });
    } else if (q.kind === 'loop') {
      if (closed) return say('이미 닫혔어요. 한 단계 되돌려 수정할 수 있어요.');
      if (i === d.dots[0] && d.dots.length < 3) return say('세 점 이상 연결한 뒤 닫아요.');
      if (i !== d.dots[0] && d.dots.includes(i)) return say('이미 지난 점이에요.');
      save({ ...d, dots: [...d.dots, i] });
    } else if (q.kind === 'points') {
      if (i !== q.anchor)
        save({ ...d, dots: d.dots.includes(i) ? d.dots.filter((j) => i !== j) : [...d.dots, i] });
    } else if (d.pending === undefined) {
      save({ ...d, pending: i });
    } else {
      const edge: Edge = [d.pending, i];
      const rest = d.edges.filter((e) => edgeKey(e) !== edgeKey(edge));
      const edges = i === d.pending ? d.edges : rest.length === d.edges.length ? [...d.edges, edge] : rest;
      save({ ...d, edges, pending: undefined }, [...history.slice(0, -1), { ...d, edges, pending: undefined }]);
    }
  }
  const anchors = q.kind === 'loop' ? q.anchors : q.kind !== 'tiles' ? [q.anchor] : [];
  const outlines = 'outlines' in q ? q.outlines : [];
  const tile = q.kind === 'tiles';
  const instructions = tile
    ? '조각 선택 → 돌리기 → 미리보기의 금색 기준점에 해당하는 격자 점을 눌러요.'
    : q.kind === 'loop'
      ? '점을 차례로 누르고 첫 점을 다시 눌러 닫아요.'
      : q.kind === 'points'
        ? '점을 누르면 표시되고 다시 누르면 취소돼요.'
        : '두 점을 누르면 선이 생겨요. 같은 두 점을 다시 누르면 지워져요.';
  return (
    <div className="cg-draw">
      <p>
        {instructions} {q.kind === 'lines' && <b>현재 {d.edges.length}개</b>}
      </p>
      {tile && (
        <div className="cg-pieces">
          {q.pieces.map((p, j) => (
            <button
              key={j}
              disabled={d.used.includes(j)}
              aria-pressed={idx === j}
              aria-label={j + 1 + '번 조각'}
              onClick={() => {
                select(j);
                setPiece(p);
                say('');
              }}
            >
              <PiecePreview piece={idx === j ? piece : p} index={j} />
            </button>
          ))}
        </div>
      )}
      <svg className="cg-board" viewBox="-.55 -.55 7.1 7.1" aria-label={kinds[q.kind]}>
        <g stroke="#183f67" strokeWidth=".065" fill="#bde5f9" strokeLinejoin="round">
          {outlines.map((v, i) => (
            <polygon key={i} points={v.map((j) => points[j]).join(' ')} />
          ))}
          {tile && q.targets.map((v, i) => <polygon key={i} points={v.join(' ')} strokeDasharray=".14 .06" />)}
          {d.placed.map((v, i) => (
            <polygon key={i} points={v.join(' ')} fill={colors[d.used[i]]} />
          ))}
        </g>
        {q.kind === 'match' &&
          q.icons?.map((f, i) => (
            <g key={i}>
              <polygon
                points={f.outline.join(' ')}
                transform={'translate(-.45 ' + (points[i][1] - 0.8) + ') scale(.27)'}
                fill="#89d5ff"
                stroke="#234166"
                strokeWidth=".24"
              />
              <text x="4.62" y={points[i][1] + 0.14} fontSize=".395" fill="#152e50" fontWeight="bold">
                {q.labels?.[i]}
              </text>
            </g>
          ))}
        <g stroke="#c33225" strokeWidth=".085" strokeLinecap="round">
          {d.edges.map(([a, b], i) => (
            <line key={i} x1={points[a][0]} y1={points[a][1]} x2={points[b][0]} y2={points[b][1]} />
          ))}
          {q.kind === 'loop' && (
            <polyline points={d.dots.map((j) => points[j]).join(' ')} fill={closed ? '#86daac88' : 'none'} />
          )}
        </g>
        {points.map(([x, y], i) => {
          const chosen = d.pending === i || d.dots.includes(i);
          const start = q.kind === 'loop' && d.dots[0] === i;
          return (
            <g
              key={i}
              role="button"
              tabIndex={0}
              aria-label={i + 1 + '번 점'}
              data-dot={i}
              onClick={() => press(i)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  press(i);
                }
              }}
            >
              <circle
                cx={x}
                cy={y}
                r={start ? 0.23 : chosen || anchors.includes(i) ? 0.18 : tile || q.kind === 'loop' ? 0.083 : 0.145}
                stroke="#16344b"
                strokeWidth=".035"
                fill={start ? '#39c986' : chosen ? '#fc5c46' : anchors.includes(i) ? '#ffbd2c' : '#204363'}
              />
              <circle cx={x} cy={y} r=".46" fill="transparent" />
            </g>
          );
        })}
      </svg>
      <div className="cg-tools">
        {tile && (
          <>
            <button disabled={idx < 0} onClick={() => setPiece(rotate(piece))}>
              ↻ 90°
            </button>
            <button disabled={idx < 0} onClick={() => setPiece(flip(piece))}>
              뒤집기
            </button>
          </>
        )}
        <button
          disabled={history.length < 2}
          onClick={() => save(history[history.length - 2], history.slice(0, -1))}
        >
          되돌리기
        </button>
        <button
          onClick={() => {
            const next = blank();
            save(next, [next]);
          }}
        >
          초기화
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
    </div>
  );
}

function Task({ q, paid }: { q: Question; paid: boolean }) {
  const [picks, setPicks] = useState<number[]>([]);
  const [values, setValues] = useState<string[]>(q.kind === 'short' ? q.fields.map(() => '') : []);
  const [drawing, setDrawing] = useState<unknown>([]);
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(false);
  const answer = q.kind === 'choice' ? picks : q.kind === 'short' ? values : drawing;
  async function send() {
    if (busy || paid) return;
    setBusy(true);
    try {
      const result = await submit(q.id, answer);
      setFeedback(
        result === 'wrong'
          ? '다시 생각해 봐요. ' + q.hint
          : result === 'changed'
            ? '다른 탭에서 문제가 바뀌었어요.'
            : result === 'earned'
              ? '정답! 1코인을 받았어요.'
              : '이미 코인을 받은 문제예요.'
      );
    } catch {
      setFeedback('저장하지 못했어요. 브라우저 저장 공간과 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="cg-task" data-id={q.id} data-kind={q.kind}>
      <h3>{q.text}</h3>
      {q.figures && (
        <div className="cg-visuals">
          {q.figures.map((f, i) => (
            <div key={i}>
              <Shape f={f} />
              {q.figures!.length > 1 && labels[i]}
            </div>
          ))}
        </div>
      )}
      {q.kind === 'choice' ? (
        <div className="cg-choice">
          {q.options.map((v, i) => (
            <button
              key={i}
              aria-pressed={picks.includes(i)}
              disabled={paid}
              onClick={() => {
                setFeedback('');
                setPicks(
                  picks.includes(i) ? picks.filter((j) => j !== i) : q.solution.length === 1 ? [i] : [...picks, i]
                );
              }}
            >
              <span>{picks.includes(i) ? (q.text.includes('×를') ? '×' : '○') : labels[i]}</span>
              {typeof v === 'string' ? v : <Shape f={v} />}
            </button>
          ))}
        </div>
      ) : q.kind === 'short' ? (
        <div className="cg-fields">
          {q.fields.map((name, i) => (
            <label key={i}>
              {name}
              <input
                value={values[i]}
                disabled={paid}
                maxLength={48}
                autoComplete="off"
                inputMode={/^\d+$/.test(q.solution[i]) ? 'numeric' : 'text'}
                onChange={(e) => {
                  setFeedback('');
                  setValues(values.map((a, j) => (j === i ? e.target.value : a)));
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) send();
                }}
              />
            </label>
          ))}
        </div>
      ) : (
        <Drawing
          q={q}
          change={(v) => {
            setFeedback('');
            setDrawing(v);
          }}
        />
      )}
      {(feedback || paid) && (
        <p className={'cg-feedback' + (paid ? ' paid' : '')} role="status">
          {feedback || '이미 코인을 받은 문제예요.'}
        </p>
      )}
      {!paid && (
        <button className="cg-submit" onClick={send} disabled={busy}>
          정답 확인
        </button>
      )}
    </section>
  );
}

export function Charge({ wallet, close }: { wallet: Wallet; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [index, jump] = useState(() =>
    Math.max(
      0,
      wallet.batch.findIndex((id) => !wallet.claimed.includes(id))
    )
  );
  const [error, setError] = useState(false);
  const id = wallet.batch[index];
  const q = byId.get(id);
  const paid = wallet.claimed.includes(id);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    ref.current?.scrollTo(0, 0);
  }, [id]);
  const replace = async () => {
    try {
      await loadSet(true);
      jump(0);
      setError(false);
    } catch {
      setError(true);
    }
  };
  if (!q) return null;
  return (
    <dialog className="charge" ref={ref} onCancel={close} aria-label="게임 코인 충전">
      <header>
        <strong>코인 충전</strong>
        <b>🪙 {wallet.balance}</b>
        <button aria-label="충전 닫기" onClick={close}>
          ×
        </button>
      </header>
      <div className="cg-body">
        <p>한 문제의 첫 정답마다 1코인 · 새 게임 1판에 1코인</p>
        {wallet.claimed.length === byId.size && <p>300개 문제의 코인을 모두 받았어요.</p>}
        <nav aria-label="문제 이동">
          {wallet.batch.map((v, i) => (
            <button
              key={v}
              aria-current={i === index}
              className={wallet.claimed.includes(v) ? 'done' : wallet.attempted.includes(v) ? 'retry' : ''}
              onClick={() => jump(i)}
            >
              {i + 1}
            </button>
          ))}
        </nav>
        <div className="cg-type">
          {index + 1} / 10　{kinds[q.kind]}
          {q.kind === 'choice' && (q.solution.length > 1 ? ' · 모두 선택' : ' · 하나 선택')}
        </div>
        <Task key={id} q={q} paid={paid} />
        <div className="cg-bottom">
          <button onClick={close}>{wallet.balance ? '게임으로' : '닫기'}</button>
          <button onClick={() => jump((index + 1) % 10)}>다음 문제 ›</button>
        </div>
        <button className="cg-new" onClick={replace}>
          새 문제 10개 뽑기
        </button>
        {error && <p>저장 공간을 확인해 주세요.</p>}
      </div>
    </dialog>
  );
}
