import { TestBed } from '@angular/core/testing';
import { ReplayStateService } from './replay-state.service';
import { ICandle } from '../../models/chart-models';

describe('ReplayStateService', () => {
  let service: ReplayStateService;

  const mockCandles: ICandle[] = Array.from({ length: 100 }, (_, i) => ({
    timestamp: 1700000000000 + i * 60000,
    open: 100 + i,
    high: 105 + i,
    low: 95 + i,
    close: 102 + i,
    volume: 1000 + i * 10
  }));

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [ReplayStateService]
    });
    service = TestBed.inject(ReplayStateService);
  });

  afterEach(() => {
    service.exitReplay();
  });

  it('should initialize inactive and return full dataset when inactive', () => {
    service.setFullDataset(mockCandles);
    expect(service.isReplayActive()).toBe(false);
    expect(service.status()).toBe('inactive');
    expect(service.visibleCandles().length).toBe(100);
  });

  it('should truncate future data upon entering replay mode', () => {
    service.setFullDataset(mockCandles);
    service.startReplayMode(50); // Cut at bar 50

    expect(service.isReplayActive()).toBe(true);
    expect(service.status()).toBe('paused');
    expect(service.currentIndex()).toBe(50);
    expect(service.visibleCandles().length).toBe(51); // 0 to 50 inclusive
    expect(service.visibleCandles()[50].close).toBe(152);

    // Verify future bars 51..99 are NOT present in visibleCandles
    expect(service.visibleCandles().find(c => c.close === 153)).toBeUndefined();
  });

  it('should step forward bar by bar without exposing future data prematurely', () => {
    service.setFullDataset(mockCandles);
    service.startReplayMode(50);

    service.stepForward();
    expect(service.currentIndex()).toBe(51);
    expect(service.visibleCandles().length).toBe(52);
    expect(service.visibleCandles()[51].close).toBe(153);

    service.stepForward();
    expect(service.currentIndex()).toBe(52);
    expect(service.visibleCandles().length).toBe(53);
  });

  it('should toggle play, pause, and speed settings', () => {
    service.setFullDataset(mockCandles);
    service.startReplayMode(50);

    service.setSpeed(2);
    expect(service.speed()).toBe(2);

    service.play();
    expect(service.isPlaying()).toBe(true);
    expect(service.status()).toBe('playing');

    service.pause();
    expect(service.isPlaying()).toBe(false);
    expect(service.status()).toBe('paused');
  });

  it('should jump to timeline index and exit replay back to full real-time dataset', () => {
    service.setFullDataset(mockCandles);
    service.startReplayMode(50);

    service.jumpToIndex(75);
    expect(service.currentIndex()).toBe(75);
    expect(service.visibleCandles().length).toBe(76);

    service.exitReplay();
    expect(service.isReplayActive()).toBe(false);
    expect(service.visibleCandles().length).toBe(100);
  });

  it('should jumpToDate closest timestamp and allow resetToStart', () => {
    service.setFullDataset(mockCandles);
    service.startReplayMode(30);

    const targetTime = mockCandles[65].timestamp;
    service.jumpToDate(targetTime);
    expect(service.currentIndex()).toBe(65);
    expect(service.visibleCandles().length).toBe(66);

    service.resetToStart();
    expect(service.currentIndex()).toBe(30);
    expect(service.status()).toBe('paused');
  });

  it('should support saving and loading replay sessions', () => {
    service.setFullDataset(mockCandles);
    service.startReplayMode(20);
    service.stepForward(); // index 21

    const saved = service.saveCurrentSession('Morning Breakdown', 'NSE:RELIANCE', '15m');
    expect(saved.id).toBeDefined();
    expect(saved.name).toBe('Morning Breakdown');
    expect(saved.startIndex).toBe(20);
    expect(saved.currentIndex).toBe(21);
    expect(service.savedSessions().length).toBe(1);

    // Change position and reload session
    service.jumpToIndex(80);
    expect(service.currentIndex()).toBe(80);

    const success = service.loadSession(saved.id);
    expect(success).toBe(true);
    expect(service.currentIndex()).toBe(21);
  });
});
