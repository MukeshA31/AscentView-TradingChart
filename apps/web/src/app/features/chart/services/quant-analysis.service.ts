import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface QuantOverlayConfig {
  enabled: boolean;
  showSwings: boolean;
  showStructure: boolean;
  showLiquidity: boolean;
  showOrderBlocks: boolean;
  showFvg: boolean;
  showKeyLevels: boolean;
  showPremiumDiscount: boolean;
  bullishColor: string;
  bearishColor: string;
  liquidityColor: string;
  levelColor: string;
}

@Injectable({ providedIn: 'root' })
export class QuantAnalysisService {
  private readonly http = inject(HttpClient);

  readonly config = signal<QuantOverlayConfig>({
    enabled: false,
    showSwings: true,
    showStructure: true,
    showLiquidity: true,
    showOrderBlocks: true,
    showFvg: true,
    showKeyLevels: true,
    showPremiumDiscount: false,
    bullishColor: '#10b981',
    bearishColor: '#ef4444',
    liquidityColor: '#f59e0b',
    levelColor: '#38bdf8'
  });

  readonly latestOverview = signal<any>(null);

  fetchOverview(symbol: string, timeframe: string): Observable<any> {
    return this.http.get<any>(
      `/api/v1/analysis/overview?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}`
    );
  }

  toggleOverlay(key: keyof QuantOverlayConfig): void {
    this.config.update(c => typeof c[key] === 'boolean' ? { ...c, [key]: !c[key] } : c);
  }
}
