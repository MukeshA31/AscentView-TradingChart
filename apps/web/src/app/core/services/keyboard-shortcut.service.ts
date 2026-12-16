import { Injectable, inject } from '@angular/core';
import { WorkstationStateService } from '../state/workstation.state';
import { NotificationService } from '../services/notification.service';

@Injectable({
  providedIn: 'root'
})
export class KeyboardShortcutService {
  private readonly state = inject(WorkstationStateService);
  private readonly notification = inject(NotificationService);

  init(): void {
    window.addEventListener('keydown', (event: KeyboardEvent) => {
      // Don't intercept if focus is inside an input or textarea
      const target = event.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        return;
      }

      // Alt + T -> Trendline
      if (event.altKey && (event.key === 't' || event.key === 'T')) {
        event.preventDefault();
        this.state.selectDrawingTool('trendline');
        this.notification.show({ type: 'info', title: 'Trendline Tool Active (Alt+T)' });
      }

      // Alt + H -> Horizontal line
      if (event.altKey && (event.key === 'h' || event.key === 'H')) {
        event.preventDefault();
        this.state.selectDrawingTool('horizontal');
        this.notification.show({ type: 'info', title: 'Horizontal Line Tool Active (Alt+H)' });
      }

      // Alt + F -> Fibonacci
      if (event.altKey && (event.key === 'f' || event.key === 'F')) {
        event.preventDefault();
        this.state.selectDrawingTool('fib_retracement');
        this.notification.show({ type: 'info', title: 'Fibonacci Tool Active (Alt+F)' });
      }

      // H -> Toggle Hand / Pan tool
      if (!event.altKey && !event.ctrlKey && !event.metaKey && (event.key === 'h' || event.key === 'H')) {
        event.preventDefault();
        this.state.selectDrawingTool('hand');
        const active = this.state.activeDrawingTool() === 'hand';
        this.notification.show({ type: 'info', title: active ? 'Hand / Pan Tool Active (H)' : 'Hand / Pan Tool Deactivated' });
      }

      // Escape -> Clear active tool
      if (event.key === 'Escape') {
        if (this.state.activeDrawingTool()) {
          this.state.selectDrawingTool(null);
          this.notification.show({ type: 'info', title: 'Drawing Tool Deactivated' });
        }
      }
    });
  }
}
