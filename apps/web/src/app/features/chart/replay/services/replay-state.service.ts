import { Injectable, signal, computed, OnDestroy } from '@angular/core';
import { ICandle } from '../../models/chart-models';
import { ReplayStatus, ReplaySpeed, IReplaySession } from '../models/replay.models';

@Injectable({
  providedIn: 'root'
})
export class ReplayStateService implements OnDestroy {
  // Underlying full dataset
  private fullDataset: ICandle[] = [];
  private playbackTimer?: any;

  readonly status = signal<ReplayStatus>('inactive');
  readonly speed = signal<ReplaySpeed>(1);
  readonly startIndex = signal<number>(0);
  readonly currentIndex = signal<number>(0);
  readonly totalBars = signal<number>(0);
  readonly savedSessions = signal<IReplaySession[]>([]);

  readonly isReplayActive = computed(() => this.status() !== 'inactive');
  readonly isPlaying = computed(() => this.status() === 'playing');

  // Strictly truncated candles up to currentIndex — guarantees NO future data leakage
  readonly visibleCandles = computed<ICandle[]>(() => {
    if (this.status() === 'inactive') {
      return this.fullDataset;
    }
    const idx = this.currentIndex();
    if (this.fullDataset.length === 0 || idx < 0) return [];
    return this.fullDataset.slice(0, Math.min(this.fullDataset.length, idx + 1));
  });

  readonly currentCandle = computed<ICandle | null>(() => {
    const list = this.visibleCandles();
    return list.length > 0 ? list[list.length - 1] : null;
  });

  readonly progressPercent = computed<number>(() => {
    const start = this.startIndex();
    const cur = this.currentIndex();
    const tot = this.totalBars();
    const range = tot - 1 - start;
    if (range <= 0) return 100;
    return Math.min(100, Math.max(0, Math.round(((cur - start) / range) * 100)));
  });

  ngOnDestroy(): void {
    this.stopPlaybackTimer();
  }

  /**
   * Initializes replay buffer with full historical candle set
   */
  setFullDataset(candles: ICandle[]): void {
    this.fullDataset = [...candles];
    this.totalBars.set(candles.length);
  }

  /**
   * Enter Replay Mode: cuts history to a specific starting bar index (or default 60% back)
   */
  startReplayMode(cutIndex?: number): void {
    const tot = this.fullDataset.length;
    if (tot === 0) return;

    const initialCut = cutIndex !== undefined ? Math.max(10, Math.min(tot - 2, cutIndex)) : Math.floor(tot * 0.65);
    this.startIndex.set(initialCut);
    this.currentIndex.set(initialCut);
    this.status.set('paused');
  }

  /**
   * Play / Pause toggle
   */
  togglePlay(): void {
    if (this.status() === 'playing') {
      this.pause();
    } else {
      this.play();
    }
  }

  play(): void {
    if (this.currentIndex() >= this.fullDataset.length - 1) {
      // If at the end, restart from startIndex
      this.currentIndex.set(this.startIndex());
    }
    this.status.set('playing');
    this.startPlaybackTimer();
  }

  pause(): void {
    this.status.set('paused');
    this.stopPlaybackTimer();
  }

  /**
   * Step forward exactly 1 candle
   */
  stepForward(): void {
    const nextIdx = this.currentIndex() + 1;
    if (nextIdx < this.fullDataset.length) {
      this.currentIndex.set(nextIdx);
    } else {
      this.pause();
    }
  }

  /**
   * Jump directly to a given timestamp or nearest historical candle
   */
  jumpToDate(targetTimestamp: number): void {
    if (this.fullDataset.length === 0) return;
    let closestIdx = 0;
    let minDiff = Infinity;
    for (let i = 0; i < this.fullDataset.length; i++) {
      const diff = Math.abs(this.fullDataset[i].timestamp - targetTimestamp);
      if (diff < minDiff) {
        minDiff = diff;
        closestIdx = i;
      }
    }
    this.jumpToIndex(closestIdx);
  }

  /**
   * Reset replay back to the starting cut point
   */
  resetToStart(): void {
    this.pause();
    this.currentIndex.set(this.startIndex());
  }

  /**
   * Save current replay session to local persistence
   */
  saveCurrentSession(name: string, symbol: string, timeframe: string): IReplaySession {
    const startIdx = this.startIndex();
    const curIdx = this.currentIndex();
    const startCandle = this.fullDataset[startIdx];
    const curCandle = this.fullDataset[curIdx];

    const session: IReplaySession = {
      id: 'session_' + Date.now(),
      name,
      symbol,
      timeframe,
      startIndex: startIdx,
      currentIndex: curIdx,
      totalBars: this.totalBars(),
      status: this.status(),
      speed: this.speed(),
      startTimestamp: startCandle ? startCandle.timestamp : 0,
      currentTimestamp: curCandle ? curCandle.timestamp : 0,
      createdAt: Date.now()
    };

    const currentSessions = this.savedSessions();
    const updated = [session, ...currentSessions];
    this.savedSessions.set(updated);
    try {
      localStorage.setItem('ascentview_replay_sessions', JSON.stringify(updated));
    } catch (e) {
      // LocalStorage fallback
    }
    return session;
  }

  /**
   * Load saved session by ID
   */
  loadSession(sessionId: string): boolean {
    const found = this.savedSessions().find(s => s.id === sessionId);
    if (!found) return false;
    this.startIndex.set(found.startIndex);
    this.currentIndex.set(found.currentIndex);
    this.speed.set(found.speed);
    this.status.set('paused');
    return true;
  }

  /**
   * Jump directly to a given bar index in the timeline
   */
  jumpToIndex(idx: number): void {
    const clamped = Math.max(this.startIndex(), Math.min(this.fullDataset.length - 1, idx));
    this.currentIndex.set(clamped);
  }

  /**
   * Set playback speed (0.5x, 1x, 2x, 3x, 5x bars per second)
   */
  setSpeed(spd: ReplaySpeed): void {
    this.speed.set(spd);
    if (this.status() === 'playing') {
      this.startPlaybackTimer();
    }
  }

  /**
   * Exit replay mode and return to real-time live data
   */
  exitReplay(): void {
    this.stopPlaybackTimer();
    this.status.set('inactive');
  }

  private startPlaybackTimer(): void {
    this.stopPlaybackTimer();
    const intervalMs = Math.round(1000 / this.speed());
    this.playbackTimer = setInterval(() => {
      if (this.currentIndex() < this.fullDataset.length - 1) {
        this.stepForward();
      } else {
        this.pause();
      }
    }, intervalMs);
  }

  private stopPlaybackTimer(): void {
    if (this.playbackTimer) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = undefined;
    }
  }
}
