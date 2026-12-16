import { Injectable, signal } from '@angular/core';

export interface ToastNotification {
  id: string;
  type: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message?: string;
  durationMs?: number;
}

@Injectable({
  providedIn: 'root'
})
export class NotificationService {
  readonly notifications = signal<ToastNotification[]>([]);

  show(notification: Omit<ToastNotification, 'id'>): void {
    const id = Math.random().toString(36).substring(2, 9);
    const toast: ToastNotification = { ...notification, id };
    
    this.notifications.update(current => [...current, toast]);

    const duration = notification.durationMs ?? 4000;
    if (duration > 0) {
      setTimeout(() => this.dismiss(id), duration);
    }
  }

  dismiss(id: string): void {
    this.notifications.update(current => current.filter(item => item.id !== id));
  }
}
