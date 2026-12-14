// 서버 연결. 시간 동기화(핑)와, 테스트용 인위적 지연/흔들림(?lag=150&jitter=40)을 지원해요.
import type { ClientEvent, ServerEvent } from '../../shared/protocol';

type BinHandler = (buf: ArrayBuffer) => void;
type JsonHandler = (m: ServerEvent) => void;

export class Net {
  ws: WebSocket | null = null;
  onBinary: BinHandler = () => {};
  onJson: JsonHandler = () => {};
  onClose: () => void = () => {};

  /** 서버시각 = performance.now()/1000 + offset */
  private offset = 0;
  private haveOffset = false;
  private samples: { rtt: number; off: number }[] = [];
  rtt = 0;
  /** 마지막으로 서버에서 뭔가 받은 시각 (performance.now, ms) */
  lastMsgAt = 0;
  bytesIn = 0;
  bytesOut = 0;

  // 지연 시뮬레이션 (한쪽 방향 기준 ms)
  private lag: number;
  private jitter: number;
  private lastSendAt = 0;
  private lastRecvAt = 0;
  private pingTimer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    const q = new URLSearchParams(location.search);
    this.lag = Number(q.get('lag') || 0) / 2;
    this.jitter = Number(q.get('jitter') || 0);
  }

  connect(name: string, token: string | null = null): Promise<void> {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const tk = token ? `&token=${encodeURIComponent(token)}` : '';
    const ws = new WebSocket(`${proto}//${location.host}/ws?name=${encodeURIComponent(name)}${tk}`);
    ws.binaryType = 'arraybuffer';
    this.drop();
    this.ws = ws;
    this.samples = [];
    this.lastMsgAt = performance.now();
    return new Promise((resolve, reject) => {
      ws.onopen = () => {
        let n = 0;
        // 처음엔 빠르게 여러 번 재서 시계를 맞추고, 그 다음엔 1초마다
        const fast = setInterval(() => {
          this.ping();
          if (++n >= 6) clearInterval(fast);
        }, 120);
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.ping(), 1000);
        resolve();
      };
      ws.onerror = () => reject(new Error('연결 실패'));
      ws.onclose = () => {
        reject(new Error('연결 끊김'));
        // 이미 버린 옛 연결이 늦게 닫히는 건 무시해요
        if (ws !== this.ws) return;
        if (this.pingTimer) clearInterval(this.pingTimer);
        this.pingTimer = null;
        this.ws = null;
        this.onClose();
      };
      ws.onmessage = (ev) => {
        if (ws !== this.ws) return;
        this.lastMsgAt = performance.now();
        const data = ev.data as ArrayBuffer | string;
        this.bytesIn += typeof data === 'string' ? data.length : data.byteLength;
        this.delayed('recv', () => {
          if (typeof data === 'string') {
            const m = JSON.parse(data) as ServerEvent;
            if (m.type === 'pong') this.onPong(m.c, m.s);
            else this.onJson(m);
          } else this.onBinary(data);
        });
      };
    });
  }

  /** 순서를 지키면서 지연시키기 (TCP처럼 순서는 안 바뀜) */
  private delayed(dir: 'send' | 'recv', fn: () => void) {
    if (!this.lag && !this.jitter) return fn();
    const now = performance.now();
    const want = now + this.lag + Math.random() * this.jitter;
    const key = dir === 'send' ? 'lastSendAt' : 'lastRecvAt';
    const at = Math.max(this[key], want);
    this[key] = at;
    setTimeout(fn, at - now);
  }

  send(data: Uint8Array<ArrayBuffer>) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    this.bytesOut += data.byteLength;
    this.delayed('send', () => ws.readyState === WebSocket.OPEN && ws.send(data));
  }

  sendJson(m: ClientEvent) {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    const s = JSON.stringify(m);
    this.delayed('send', () => ws.readyState === WebSocket.OPEN && ws.send(s));
  }

  private ping() {
    this.sendJson({ type: 'ping', c: performance.now() / 1000 });
  }

  private onPong(c: number, s: number) {
    const now = performance.now() / 1000;
    const rtt = now - c;
    const off = s + rtt / 2 - now;
    this.samples.push({ rtt, off });
    if (this.samples.length > 10) this.samples.shift();
    // RTT가 가장 짧았던 측정이 가장 정확해요
    const best = this.samples.reduce((a, b) => (b.rtt < a.rtt ? b : a));
    this.rtt = this.rtt ? this.rtt * 0.8 + rtt * 0.2 : rtt;
    if (!this.haveOffset || Math.abs(best.off - this.offset) > 0.25) {
      this.offset = best.off;
      this.haveOffset = true;
    } else {
      this.offset += (best.off - this.offset) * 0.1;
    }
  }

  get synced() {
    return this.haveOffset;
  }

  serverNow() {
    return performance.now() / 1000 + this.offset;
  }

  get open() {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  /** 지금 연결을 조용히 버려요 (onClose 안 부름). 휴대폰이 잠들었다 깨서 죽은 연결일 때 */
  drop() {
    const ws = this.ws;
    this.ws = null;
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = null;
    if (ws && ws.readyState <= WebSocket.OPEN) {
      try {
        ws.close();
      } catch {
        /* 이미 닫힘 */
      }
    }
  }

  close() {
    this.ws?.close();
  }
}
