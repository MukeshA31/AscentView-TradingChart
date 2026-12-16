import { Injectable, OnDestroy } from '@angular/core';
import { Subject } from 'rxjs';

export type CrossTabAuthEvent =
  | { type: 'LOGIN'; timestamp: number }
  | { type: 'LOGOUT'; timestamp: number }
  | { type: 'SESSION_REVOKED'; reason: string; timestamp: number }
  | { type: 'SUBSCRIPTION_UPDATED'; timestamp: number };

@Injectable({
  providedIn: 'root',
})
export class SessionSyncService implements OnDestroy {
  private channel: BroadcastChannel | null = null;
  private readonly eventsSubject = new Subject<CrossTabAuthEvent>();
  readonly events$ = this.eventsSubject.asObservable();

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.channel = new BroadcastChannel('ascentview_auth_sync');
        this.channel.onmessage = (evt: MessageEvent<CrossTabAuthEvent>) => {
          if (evt.data?.type) {
            this.eventsSubject.next(evt.data);
          }
        };
      } catch {
        this.channel = null;
      }
    }
  }

  broadcast(event: CrossTabAuthEvent): void {
    try {
      this.channel?.postMessage(event);
    } catch {
      // Ignore BroadcastChannel errors
    }
  }

  ngOnDestroy(): void {
    this.channel?.close();
  }
}
