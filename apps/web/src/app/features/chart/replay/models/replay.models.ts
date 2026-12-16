import { ICandle } from '../../models/chart-models';

export type ReplayStatus = 'inactive' | 'selecting_cut' | 'playing' | 'paused';
export type ReplaySpeed = 0.5 | 1 | 2 | 3 | 5;

export interface IReplaySession {
  id: string;
  name: string;
  symbol: string;
  timeframe: string;
  startIndex: number;      // Index of initial cut bar
  currentIndex: number;    // Index of the latest visible bar in replay
  totalBars: number;
  status: ReplayStatus;
  speed: ReplaySpeed;
  startTimestamp: number;
  currentTimestamp: number;
  createdAt: number;
}

export interface IReplayState {
  isActive: boolean;
  status: ReplayStatus;
  speed: ReplaySpeed;
  currentIndex: number;
  totalBars: number;
  currentCandle: ICandle | null;
  progressPercent: number;
}
