import { canStream, packSnapshot, unpackSnapshot } from './battleNet';
import Peer, { type DataConnection } from 'peerjs';

import type { UnitClass as BattleUnitClass } from './battleRules';

export interface NetUnitState {
  id: number;
  team: 'ally' | 'enemy'; // ally = Host (left blue), enemy = Guest (right crimson)
  unitClass: BattleUnitClass;
  x: number;
  y: number;
  vx: number;
  vy: number;
  hp: number;
  maxHp: number;
  inCombat: boolean;
  aimX: number;
  aimY: number;
  windupTimer: number;
  strikeTimer: number;
  recoilTimer: number;
  deployTimer: number;
  deployed: boolean;
  hitFlash: number;
  dying: boolean;
  deathTimer: number;
  deathDir: number;
  stridePhase: number;
}

export interface NetProjectileState {
  id: number;
  sourceClass: BattleUnitClass;
  guardSlot?: number;
  team: 'ally' | 'enemy';
  kind: 'arrow' | 'cannonball';
  startX: number;
  startY: number;
  targetX: number;
  targetY: number;
  targetId?: number | null;
  t: number;
  duration?: number;
  arcHeight: number;
}

export interface BattleNetSnapshot {
  seq: number;
  timeMs?: number;
  units: NetUnitState[];
  projectiles: NetProjectileState[];
  hostBreak: number;
  guestBreak: number;
  goalBreak: number;
  hostWallHp: number;
  hostWallMaxHp: number;
  guestWallHp: number;
  guestWallMaxHp: number;
  hostScore: number;
  guestScore: number;
  hostCount: number;
  guestCount: number;
  banner: string | null;
}

export type BattleP2PMessage =
  | { type: 'hello'; role: 'host' | 'guest' }
  | { type: 'guest_ready' }
  | { type: 'start_match'; goalBreak: number; questionStart?: number }
  | {
      type: 'guest_summon';
      unitClass: BattleUnitClass;
      count: number;
      tileName: string;
      scoreGain: number;
    }
  | { type: 'snapshot'; data: BattleNetSnapshot }
  | {
      type: 'match_over';
      winner: 'host' | 'guest';
      hostScore: number;
      guestScore: number;
      hostBreak: number;
      guestBreak: number;
    };

export type P2PConnectionState = 'idle' | 'hosting' | 'connecting' | 'connected' | 'error' | 'closed';

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// Old clients use a shorter field and cannot render swordsmen or longbows.
const PEER_PREFIX = 'royalpoly-pvp-v3-';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

/**
 * Host-Authoritative P2P Session (No dedicated game server!)
 * - Uses WebRTC DataChannel via PeerJS for cross-device / internet P2P.
 * - Simultaneously listens on BroadcastChannel for zero-latency same-browser 2-tab P2P.
 */
export class BattleP2PSession {
  readonly role: 'host' | 'guest';
  readonly roomCode: string;

  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private bc: BroadcastChannel | null = null;
  private transport: 'none' | 'webrtc' | 'broadcast' = 'none';
  private destroyed = false;
  get local() { return this.transport === 'broadcast'; }
  get connected() { return !this.destroyed && (this.local || !!this.conn?.open); }
  get canSendSnapshot() {
    return this.connected && (this.local || canStream(this.conn!.dataChannel.bufferedAmount));
  }
  private guestId = Math.random().toString(36).slice(2);
  private joinTimer?: number;
  private onPageHide = () => this.destroy();

  private disconnected(): void {
    if (this.destroyed) return;
    this.destroy();
    this.onStateCb('closed', '상대방과의 연결이 끊겨 대결이 종료됐어요. 새 방에서 다시 시작하세요.');
  }

  private onMessageCb: (msg: BattleP2PMessage) => void;
  private onStateCb: (state: P2PConnectionState, detail?: string) => void;

  constructor(
    role: 'host' | 'guest',
    roomCode: string,
    onMessage: (msg: BattleP2PMessage) => void,
    onState: (state: P2PConnectionState, detail?: string) => void
  ) {
    this.role = role;
    this.roomCode = normalizeRoomCode(roomCode);
    this.onMessageCb = onMessage;
    this.onStateCb = onState;
  }

  start(): void {
    if (this.destroyed) return;
    window.addEventListener('pagehide', this.onPageHide);

    // 1. Always set up BroadcastChannel for instant same-browser 2-tab play
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel(`${PEER_PREFIX}${this.roomCode}`);
        this.bc.onmessage = (ev) => {
          if (this.destroyed || this.transport === 'webrtc') return;
          const payload = ev.data as { sender: 'host' | 'guest'; guestId: string; msg: BattleP2PMessage | { type: 'leave' } | { type: 'busy' } } | null;
          if (!payload?.msg || !payload.guestId || payload.sender === this.role) return;
          if (this.role === 'host' && payload.msg.type === 'hello') {
            if (this.transport !== 'none' || this.conn) {
              this.bc?.postMessage({ sender: 'host', guestId: payload.guestId, msg: { type: 'busy' } });
              return;
            }
            this.guestId = payload.guestId;
            this.transport = 'broadcast';
            this.send({ type: 'hello', role: 'host' });
            this.onStateCb('connected', '로컬 P2P 연결됨');
            return;
          }
          if (payload.guestId !== this.guestId) return;
          const msg = payload.msg;
          if (msg.type === 'busy') {
            this.destroy();
            this.onStateCb('error', '이미 대결 중인 방이에요. 다른 코드를 입력하세요.');
          } else if (msg.type === 'leave') {
            this.disconnected();
          } else if (msg.type === 'hello' && this.role === 'guest') {
            this.transport = 'broadcast';
            this.onStateCb('connected', '로컬 P2P 호스트 접속 완료');
          } else if (this.transport === 'broadcast') {
            this.onMessageCb(msg);
          }
        };
      } catch {
        this.bc = null;
      }
    }

    // 2. Set up WebRTC P2P via PeerJS
    if (this.role === 'host') {
      this.onStateCb('hosting', `입장코드 ${this.roomCode} 대기 중...`);
      try {
        const peerId = `${PEER_PREFIX}${this.roomCode}`;
        this.peer = new Peer(peerId, { debug: 0 });
        this.peer.on('open', () => {
          if (this.destroyed || this.transport !== 'none') return;
          this.onStateCb('hosting', `입장코드 ${this.roomCode} 개설 완료 · 게스트 대기 중`);
        });
        this.peer.on('connection', (dc) => {
          if (this.destroyed || this.transport !== 'none' || this.conn) {
            dc.close();
            return;
          }
          this.conn = dc;
          dc.on('open', () => {
            if (this.destroyed) return;
            this.transport = 'webrtc';
            this.send({ type: 'hello', role: 'host' });
            this.onStateCb('connected', 'WebRTC P2P 연결됨 (호스트 서버 활성)');
          });
          dc.on('data', (raw) => {
            if (this.destroyed) return;
            if (raw && typeof raw === 'object' && 'type' in (raw as object)) {
              this.onMessageCb(raw as BattleP2PMessage);
            }
          });
          dc.on('close', () => {
            this.conn = null;
            if (this.transport === 'webrtc') this.disconnected();
          });
        });
        this.peer.on('error', (err) => {
          if (this.destroyed || this.transport !== 'none') return;
          // If PeerJS broker is unavailable, BroadcastChannel still works for same-device tabs!
          const msg = err?.message || 'P2P 시그널링 연결 지연';
          this.onStateCb('hosting', `입장코드 ${this.roomCode} 대기 중 (${msg})`);
        });
      } catch {
        // Fallback to BroadcastChannel only
      }
    } else {
      this.onStateCb('connecting', `코드 ${this.roomCode} 호스트 찾는 중...`);
      this.joinTimer = window.setTimeout(() => {
        if (this.destroyed || this.transport !== 'none') return;
        this.destroy();
        this.onStateCb('error', '연결 시간이 초과됐어요. 코드를 확인하고 다시 시도하세요.');
      }, 12000);
      // Ping local BroadcastChannel immediately for instant same-browser pairing
      if (this.bc) {
        this.send({ type: 'hello', role: 'guest' });
      }
      // Also connect over WebRTC via PeerJS
      try {
        this.peer = new Peer({ debug: 0 });
        this.peer.on('open', () => {
          if (this.destroyed || this.transport === 'broadcast') return;
          const dc = this.peer!.connect(`${PEER_PREFIX}${this.roomCode}`, { reliable: true, metadata: { compactBattle: 1 } });
          this.conn = dc;
          dc.on('open', () => {
            if (this.destroyed || this.transport === 'broadcast') return;
            this.transport = 'webrtc';
            this.send({ type: 'hello', role: 'guest' });
            this.onStateCb('connected', 'WebRTC P2P 호스트 접속 완료');
          });
          dc.on('data', (raw) => {
            if (this.destroyed || this.transport !== 'webrtc') return;
            if (!raw || typeof raw !== 'object' || !('type' in raw)) return;
            if (raw.type === 'compact' && 'data' in raw) {
              this.onMessageCb({ type: 'snapshot', data: unpackSnapshot(raw.data as ReturnType<typeof packSnapshot>) });
            } else {
              this.onMessageCb(raw as BattleP2PMessage);
            }
          });
          dc.on('close', () => {
            if (this.transport === 'webrtc') this.disconnected();
          });
          dc.on('error', () => {
            if (!this.destroyed && this.transport === 'none') {
              this.onStateCb('error', '입장코드를 찾을 수 없습니다. 호스트 코드를 확인해 주세요.');
            }
          });
        });
        this.peer.on('error', () => {
          if (this.destroyed || this.transport !== 'none') return;
          this.onStateCb('error', '호스트에 연결할 수 없습니다. 입장코드를 다시 확인해 주세요.');
        });
      } catch {
        if (this.transport === 'none') {
          this.onStateCb('error', 'P2P 연결을 초기화하지 못했습니다.');
        }
      }
    }
  }

  send(msg: BattleP2PMessage): void {
    if (this.destroyed) return;
    if (this.transport === 'webrtc' && this.conn?.open) {
      // Only use tuples when the guest advertises support. Older tabs keep working.
      if (msg.type === 'snapshot' && this.conn.metadata?.compactBattle === 1) {
        this.conn.send({ type: 'compact', data: packSnapshot(msg.data) });
      } else {
        this.conn.send(msg);
      }
    } else if (this.bc && (this.transport === 'broadcast' || msg.type === 'hello')) {
      this.bc.postMessage({ sender: this.role, guestId: this.guestId, msg });
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    window.removeEventListener('pagehide', this.onPageHide);
    window.clearTimeout(this.joinTimer);
    if (this.transport === 'broadcast') {
      this.bc?.postMessage({ sender: this.role, guestId: this.guestId, msg: { type: 'leave' } });
    }
    try {
      this.conn?.close();
    } catch {
      // ignore
    }
    try {
      this.peer?.destroy();
    } catch {
      // ignore
    }
    try {
      this.bc?.close();
    } catch {
      // ignore
    }
    this.conn = null;
    this.peer = null;
    this.bc = null;
  }
}
