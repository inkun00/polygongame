import React, { useEffect, useState } from 'react';
import {
  fetchTop10,
  HALL_OF_FAME_MODES,
  isSupabaseConfigured,
  type HallOfFameEntry,
  type HallOfFameMode,
} from '../game/supabase';
import { sound } from '../game/audio';
import { GameIcon } from './GameIcon';

interface Props {
  initialMode?: HallOfFameMode;
  highlightEntryId?: string | null;
  onClose: () => void;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${m}/${day}`;
}

export const HallOfFameModal: React.FC<Props> = ({
  initialMode = 'mine',
  highlightEntryId = null,
  onClose,
}) => {
  const [selectedMode, setSelectedMode] = useState<HallOfFameMode>(initialMode);
  const [entries, setEntries] = useState<HallOfFameEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState<'firebase' | 'local'>(isSupabaseConfigured ? 'firebase' : 'local');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    fetchTop10(selectedMode).then((res) => {
      if (!active) return;
      setEntries(res.entries);
      setSource(res.source);
      setErrorMsg(res.error ?? null);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [selectedMode]);

  const activeMeta = HALL_OF_FAME_MODES.find((m) => m.id === selectedMode) ?? HALL_OF_FAME_MODES[0];

  return (
    <div className="hof-backdrop" role="dialog" aria-modal="true" aria-label="명예의 전당">
      <div className="hof-modal">
        <div className="hof-header">
          <div className="hof-title-wrap">
            <h2><GameIcon name="trophy" size={24} /> 명예의 전당 (TOP 10)</h2>
            <span className={`hof-db-badge ${source === 'firebase' ? 'is-live' : 'is-local'}`}>
              {source === 'firebase' ? 'Firebase Firestore 실시간 연동' : '로컬 저장 (Firebase 설정 대기)'}
            </span>
          </div>
          <button
            type="button"
            className="hof-close-btn"
            onClick={() => {
              sound.playClick();
              onClose();
            }}
            aria-label="닫기"
          >
            ✕
          </button>
        </div>

        <div className="hof-mode-tabs" role="tablist">
          {HALL_OF_FAME_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={selectedMode === m.id}
              className={`hof-tab-btn ${selectedMode === m.id ? 'is-active' : ''}`}
              onClick={() => {
                sound.playClick();
                setSelectedMode(m.id);
              }}
            >
              <GameIcon name={m.id} size={16} />
              <span>{m.label}</span>
            </button>
          ))}
        </div>

        <div className="hof-body">
          <div className="hof-mode-heading">
            <strong>
              <GameIcon name={activeMeta.id} size={18} /> {activeMeta.label} TOP 10
            </strong>
            <small>10위 이내 달성 시 닉네임 등록 가능</small>
          </div>

          {errorMsg && <div className="hof-error-banner">⚠️ {errorMsg}</div>}

          {loading ? (
            <div className="hof-empty">순위를 불러오는 중...</div>
          ) : entries.length === 0 ? (
            <div className="hof-empty">
              아직 등록된 기록이 없습니다.
              <br />
              <strong>첫 번째 1위 영웅</strong>이 되어 보세요!
            </div>
          ) : (
            <table className="hof-table">
              <thead>
                <tr>
                  <th>순위</th>
                  <th>닉네임</th>
                  <th>점수</th>
                  <th>실수</th>
                  <th>날짜</th>
                </tr>
              </thead>
              <tbody>
                {entries.slice(0, 10).map((row, idx) => {
                  const rank = idx + 1;
                  const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `${rank}`;
                  const isMine = highlightEntryId && row.id === highlightEntryId;
                  return (
                    <tr
                      key={row.id}
                      className={`${rank <= 3 ? `is-top-${rank}` : ''} ${isMine ? 'is-highlight' : ''}`}
                    >
                      <td className="hof-rank-cell">{medal}</td>
                      <td className="hof-nick-cell">
                        {row.nickname}
                        {row.cleared && <span className="hof-clear-tag">클리어</span>}
                      </td>
                      <td className="hof-score-cell">{row.score.toLocaleString()}점</td>
                      <td className="hof-mistake-cell">{row.mistakes}회</td>
                      <td className="hof-date-cell">{formatDate(row.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
