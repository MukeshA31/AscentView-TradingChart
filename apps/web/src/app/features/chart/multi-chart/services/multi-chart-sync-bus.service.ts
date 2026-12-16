import { Injectable } from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { ICrosshairSyncEvent, IVisibleRangeSyncEvent } from '../models/multi-chart.models';
import { Timeframe } from '../../../../core/state/workstation.state';

export interface ISymbolSyncEvent {
  sourcePaneId: string;
  symbol: string;
}

export interface ITimeframeSyncEvent {
  sourcePaneId: string;
  timeframe: Timeframe;
}

@Injectable({
  providedIn: 'root'
})
export class MultiChartSyncBusService {
  private readonly crosshair$ = new Subject<ICrosshairSyncEvent>();
  private readonly visibleRange$ = new Subject<IVisibleRangeSyncEvent>();
  private readonly symbol$ = new Subject<ISymbolSyncEvent>();
  private readonly timeframe$ = new Subject<ITimeframeSyncEvent>();

  get crosshairEvents$(): Observable<ICrosshairSyncEvent> {
    return this.crosshair$.asObservable();
  }

  get visibleRangeEvents$(): Observable<IVisibleRangeSyncEvent> {
    return this.visibleRange$.asObservable();
  }

  get symbolEvents$(): Observable<ISymbolSyncEvent> {
    return this.symbol$.asObservable();
  }

  get timeframeEvents$(): Observable<ITimeframeSyncEvent> {
    return this.timeframe$.asObservable();
  }

  broadcastCrosshair(event: ICrosshairSyncEvent): void {
    this.crosshair$.next(event);
  }

  broadcastVisibleRange(event: IVisibleRangeSyncEvent): void {
    this.visibleRange$.next(event);
  }

  broadcastSymbol(event: ISymbolSyncEvent): void {
    this.symbol$.next(event);
  }

  broadcastTimeframe(event: ITimeframeSyncEvent): void {
    this.timeframe$.next(event);
  }
}
