import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReplayStateService } from '../services/replay-state.service';
import { ReplaySpeed } from '../models/replay.models';

@Component({
  selector: 'app-chart-replay-toolbar',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="replay-floating-toolbar">
      <!-- Title & Live Pulse -->
      <div class="replay-brand" title="AscentView Replay Mode">
        <span class="pulse-dot" [class.playing]="replay.isPlaying()"></span>
        <span class="title">REPLAY</span>
      </div>

      <div class="divider"></div>

      <!-- Play / Pause Button -->
      <button 
        class="ctrl-btn play-btn" 
        [class.playing]="replay.isPlaying()"
        (click)="replay.togglePlay()" 
        [title]="replay.isPlaying() ? 'Pause Replay' : 'Play Replay'">
        <span>{{ replay.isPlaying() ? '⏸' : '▶' }}</span>
      </button>

      <!-- Step Forward 1 Bar -->
      <button 
        class="ctrl-btn" 
        (click)="replay.stepForward()" 
        title="Step Forward 1 Bar (→)">
        <span>⏭</span>
      </button>

      <div class="divider"></div>

      <!-- Speed Selector (Compact) -->
      <div class="speed-group">
        @for (spd of speeds; track spd) {
          <button 
            class="speed-btn" 
            [class.active]="replay.speed() === spd"
            (click)="replay.setSpeed(spd)">
            {{ spd }}x
          </button>
        }
      </div>

      <div class="divider"></div>

      <!-- Timeline Progress Info -->
      <div class="progress-wrap">
        @if (replay.currentCandle(); as c) {
          <span class="curr-time">{{ c.timestamp | date:'dd MMM HH:mm' }}</span>
        }
        <span class="pct">{{ replay.progressPercent() }}%</span>
      </div>

      <div class="divider"></div>

      <!-- Exit Replay Mode -->
      <button class="ctrl-btn exit-btn" (click)="replay.exitReplay()" title="Exit Replay">
        <span>✕ Exit</span>
      </button>
    </div>
  `,
  styles: [`
    :host {
      display: block;
      position: absolute;
      bottom: 70px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 40;
      pointer-events: none;
    }
    .replay-floating-toolbar {
      pointer-events: auto;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      background: var(--glass-surface-panel);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      border: 1px solid var(--border-elevated);
      border-radius: var(--radius-pill);
      box-shadow: var(--shadow-glass-elevated);
      user-select: none;
      white-space: nowrap;
    }
    .replay-brand {
      display: flex;
      align-items: center;
      gap: 5px;
      .pulse-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #f5a623;
        box-shadow: 0 0 6px rgba(245, 166, 35, 0.5);
        &.playing {
          background: var(--accent-lime);
          box-shadow: 0 0 8px var(--accent-lime-glow);
        }
      }
      .title {
        font-size: 10px;
        font-weight: 800;
        letter-spacing: 0.6px;
        color: var(--text-primary);
      }
    }
    .divider {
      width: 1px;
      height: 14px;
      background: var(--border-primary);
    }
    .ctrl-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 3px 8px;
      border-radius: var(--radius-pill);
      font-size: 10px;
      font-weight: 600;
      background: var(--glass-surface-base);
      border: 1px solid var(--border-subtle);
      color: var(--text-primary);
      cursor: pointer;
      white-space: nowrap;
      box-shadow: var(--rim-highlight-soft);
      transition: all 0.15s ease;
      &:hover {
        background: var(--glass-surface-pill-hover);
        border-color: var(--border-elevated);
      }
      &.play-btn {
        background: linear-gradient(180deg, #3b82f6 0%, #2563eb 100%);
        border-color: rgba(255, 255, 255, 0.25);
        color: #fff;
        min-width: 24px;
        box-shadow: 0 2px 8px rgba(37, 99, 235, 0.4), var(--rim-highlight);
        &.playing {
          background: linear-gradient(180deg, #f59e0b 0%, #d97706 100%);
          border-color: rgba(255, 255, 255, 0.25);
          box-shadow: 0 2px 8px rgba(217, 119, 6, 0.4);
        }
      }
      &.exit-btn {
        color: var(--color-bear);
        &:hover {
          background: var(--color-bear-surface);
          border-color: rgba(244, 63, 94, 0.4);
        }
      }
    }
    .speed-group {
      display: flex;
      gap: 2px;
      background: rgba(0, 0, 0, 0.25);
      padding: 2px;
      border-radius: var(--radius-pill);
      border: 1px solid var(--border-subtle);
      .speed-btn {
        padding: 2px 6px;
        font-size: 9px;
        font-weight: 600;
        color: var(--text-secondary);
        border-radius: var(--radius-pill);
        cursor: pointer;
        transition: all 0.14s ease;
        &:hover {
          color: var(--text-primary);
        }
        &.active {
          background: var(--glass-surface-pill-active);
          color: #ffffff;
          box-shadow: var(--rim-highlight-soft);
        }
      }
    }
    .progress-wrap {
      display: flex;
      align-items: center;
      gap: 4px;
      font-family: var(--font-mono);
      font-size: 9px;
      .curr-time { color: var(--text-primary); white-space: nowrap; }
      .pct { color: var(--ascent-brand); font-weight: 600; font-size: 9px; }
    }
  `]
})
export class ChartReplayToolbarComponent {
  readonly replay = inject(ReplayStateService);
  readonly speeds: ReplaySpeed[] = [0.5, 1, 2, 3, 5];
}
