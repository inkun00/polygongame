import React from 'react';
import { sound } from '../game/audio';
import type { HallOfFameMode } from '../game/supabase';
import { GameIcon } from './GameIcon';

interface ModeGuideSpec {
  title: string;
  goal: string;
  steps: string[];
  warning: string;
}

const MODE_GUIDES: Record<HallOfFameMode, ModeGuideSpec> = {
  mine: {
    title: '광산 드릴 구출',
    goal: '상단에 제시된 목표 도형 타일만 골라 모두 부수세요!',
    steps: [
      '아래 퍼즐 판에서 목표 도형(예: 다각형, 정다각형, 사각형 등)을 클릭해 파괴합니다.',
      '목표 도형이 바뀔 때마다 새 안내 팝업이 뜹니다.',
      '타일을 부술수록 드릴 벽을 왼쪽으로 밀어내 왕을 구할 수 있습니다.',
    ],
    warning: '드릴 벽이 왕에게 닿으면 게임 오버! 틀린 타일을 누르면 드릴이 더 빨리 다가옵니다.',
  },
  acid: {
    title: '슬라임 배수',
    goal: '제시된 조건에 맞는 도형 타일을 부숴 초록 슬라임을 아래로 빼내세요!',
    steps: [
      '상단 지시(예: 비다각형, 오각형 등)에 해당하는 타일을 클릭해 깨뜨립니다.',
      '타일이 사라진 빈 공간으로 위에서 쏟아지는 초록 슬라임이 흘러 내려갑니다.',
      '목표 타일을 모두 없애면 다음 스테이지로 넘어가며 속도가 빨라집니다.',
    ],
    warning: '슬라임이 차올라 왕에게 닿으면 패배합니다!',
  },
  monster: {
    title: '문지기 구출',
    goal: '목표 도형을 빠르게 부숴 벽을 왼쪽으로 밀어내고 괴물 손을 피하세요!',
    steps: [
      '목표를 확인한 뒤 표시된 개수만큼 도형을 부수세요. 4단계부터는 목표가 더 자주 바뀝니다.',
      '타일을 부술 때마다 돌덩어리가 사라지며 벽과 왕이 왼쪽 안전지대로 이동합니다.',
      '괴물 손은 절대 뒤로 물러나지 않으니 빠르게 밀어내야 합니다.',
    ],
    warning: '오른쪽에서 다가오는 괴물 손이 왕에게 닿으면 게임 오버!',
  },
  quiz: {
    title: '불길의 성문',
    goal: '다각형 퀴즈의 정답 글자 블록을 순서대로 눌러 용암을 아래로 빼내세요!',
    steps: [
      '문제를 읽고 답을 순서대로 누르세요. 숫자는 입력칸에 쓰고 확인을 눌러도 됩니다.',
      '대각선 그리기 판이 나오면 이웃하지 않은 꼭짓점 두 개를 이어 보세요.',
      '정답 블록이 사라지면 그 빈 공간으로 용암이 흘러 내려가 수위가 낮아집니다.',
    ],
    warning: '용암이 난간 위 왕에게 닿으면 게임 오버!',
  },
  ice: {
    title: '얼음 다리',
    goal: '다각형 카드와 그 성질(대각선 수·변의 개수 등) 카드를 짝지어 없애세요!',
    steps: [
      '서로 짝이 맞는 두 장의 얼음 카드를 차례대로 클릭합니다.',
      '변이 4개 이상인 도형 그림을 누르면 확대된 도형에 대각선을 직접 그어 볼 수 있습니다.',
      '짝을 맞춘 공간으로 얼음물이 흘러 내려가며 수위가 내려갑니다.',
    ],
    warning: '얼음물이 차올라 왕에게 닿으면 패배합니다!',
  },
  pattern: {
    title: '모양 조각 성벽',
    goal: '여러 다각형 조각을 회전·배치해 테두리 안의 면적을 빈틈없이 100% 채우세요!',
    steps: [
      '하단에서 원하는 다각형 조각을 선택하고, [회전] 버튼 또는 키보드 T키(우클릭)로 방향을 맞춥니다.',
      '정답이 하나로 정해져 있지 않으니 어떤 조각 조합이든 빈틈없이 채우면 성공입니다.',
      '놓은 조각을 다시 누르면 배치가 취소되고, 그 조각으로 얻은 점수와 방어 효과도 사라집니다.',
    ],
    warning: '오른쪽에서 다가오는 거대 철갑 공성 기둥이 왕을 덮치기 전에 성벽을 완성하세요!',
  },
  battle: {
    title: '왕국 대결전',
    goal: '도형 문제를 풀어 여섯 병종을 소환하고 적 성벽을 무너뜨리세요!',
    steps: [
      '도형 찾기는 검병, 한 점에서 대각선 긋기는 장궁병을 소환해요. 모든 대각선 긋기와 단답 퀴즈도 있어요.',
      '검병은 창병에게, 장궁병은 궁병에게 강해요. 전장 아래 병종 상성에서 능력치를 확인하세요.',
      '도형 찾기와 단답 퀴즈는 틀려도 카드가 사라져요. 8장을 다 쓰면 5초 후 다시 보급돼요.',
    ],
    warning: '양쪽 성벽은 궁병 3명씩 지켜요. 내 성벽이 무너지면 패배해요. 대결에서는 방장이 왼쪽, 참가자가 오른쪽이에요.',
  },
};

interface ModeIntroPopupProps {
  mode: HallOfFameMode;
  onStart: () => void;
  onBack: () => void;
}

export const ModeIntroPopup: React.FC<ModeIntroPopupProps> = ({ mode, onStart, onBack }) => {
  const guide = MODE_GUIDES[mode];

  return (
    <div className="mode-intro-backdrop" role="dialog" aria-modal="true" aria-label={`${guide.title} 게임 방법`}>
      <div className="mode-intro-card">
        <div className="mode-intro-header">
          <GameIcon name={mode} size={44} />
          <div>
            <span className="mode-intro-eyebrow">작전 브리핑</span>
            <h2>{guide.title}</h2>
          </div>
        </div>

        <div className="mode-intro-goal">
          <strong>목표</strong>
          <p>{guide.goal}</p>
        </div>

        <ul className="mode-intro-steps">
          {guide.steps.map((step, i) => (
            <li key={i}>
              <span className="mode-intro-num">{i + 1}</span>
              <span>{step}</span>
            </li>
          ))}
        </ul>

        <div className="mode-intro-warn">
          <strong>주의:</strong> {guide.warning}
        </div>

        <div className="mode-intro-actions">
          <button
            type="button"
            className="royal-action-btn mode-intro-start-btn"
            onClick={() => {
              sound.unlock();
              sound.playClick();
              onStart();
            }}
          >
            <GameIcon name="battle" size={18} /> {mode==='battle'?'대기실 입장':'작전 시작 · 1코인'}
          </button>
          <button
            type="button"
            className="royal-choice-btn"
            onClick={() => {
              sound.playClick();
              onBack();
            }}
          >
            돌아가기
          </button>
        </div>
      </div>
    </div>
  );
};
