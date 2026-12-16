import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface IIndexSummary {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
}

export interface IMarketMover {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  volume: number;
}

export interface IVolumeLeader {
  symbol: string;
  name: string;
  price: number;
  volume: number;
  turnover: number;
}

export interface IMarketOverview {
  indices: IIndexSummary[];
  topGainers: IMarketMover[];
  topLosers: IMarketMover[];
  volumeLeaders: IVolumeLeader[];
  marketBreadth: {
    advances: number;
    declines: number;
    unchanged: number;
    totalVolume: number;
  };
}

export interface IEconomicCalendarEvent {
  id: string;
  country: string;
  event: string;
  date: string;
  time: string;
  importance: 'low' | 'medium' | 'high';
  actual?: string;
  forecast?: string;
  previous: string;
  source: string;
}

@Injectable({
  providedIn: 'root'
})
export class AdvancedMarketToolsService {
  private readonly http = inject(HttpClient);

  getMarketOverview(): Observable<IMarketOverview> {
    return this.http.get<IMarketOverview>('http://localhost:4000/api/v1/market/overview');
  }

  getEconomicCalendar(country?: string): Observable<IEconomicCalendarEvent[]> {
    const url = country && country !== 'ALL'
      ? `http://localhost:4000/api/v1/market/economic-calendar?country=${encodeURIComponent(country)}`
      : 'http://localhost:4000/api/v1/market/economic-calendar';
    return this.http.get<IEconomicCalendarEvent[]>(url);
  }
}
