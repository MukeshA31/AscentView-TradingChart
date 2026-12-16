import { Injectable, signal, computed } from '@angular/core';
import { IDrawing, ILogicalPoint, DrawingType } from '../models/drawing-models';

@Injectable({
  providedIn: 'root'
})
export class DrawingStateService {
  private readonly STORAGE_KEY = 'ascentview_drawings_v1';

  // Active drawings on the chart
  readonly drawings = signal<IDrawing[]>([]);

  // Selected drawing
  readonly selectedDrawingId = signal<string | null>(null);

  // Undo / Redo history stacks
  private undoStack: IDrawing[][] = [];
  private redoStack: IDrawing[][] = [];

  readonly canUndo = signal<boolean>(false);
  readonly canRedo = signal<boolean>(false);

  // Left-Dock Tool Modes & Preferences
  readonly magnetMode = signal<boolean>(false);
  readonly stayInDrawingMode = signal<boolean>(false);
  readonly lockAllDrawings = signal<boolean>(false);
  readonly hideAllDrawings = signal<boolean>(false);
  readonly favoriteTools = signal<string[]>([]);
  readonly activeStampGlyph = signal<string>('★');

  readonly selectedDrawing = computed(() => {
    const id = this.selectedDrawingId();
    if (!id) return null;
    return this.drawings().find(d => d.id === id) || null;
  });

  constructor() {
    this.loadFromStorage();
  }

  private pushHistory(): void {
    // Clone snapshot of drawings
    const snapshot = JSON.parse(JSON.stringify(this.drawings()));
    this.undoStack.push(snapshot);
    if (this.undoStack.length > 50) this.undoStack.shift();
    this.redoStack = []; // Clear redo on new action
    this.updateHistorySignals();
  }

  private updateHistorySignals(): void {
    this.canUndo.set(this.undoStack.length > 0);
    this.canRedo.set(this.redoStack.length > 0);
  }

  public addDrawing(
    type: DrawingType,
    symbol: string,
    points: ILogicalPoint[],
    customStyle = {},
    extraProps?: Record<string, any>
  ): IDrawing {
    this.pushHistory();

    const id = 'draw_' + Math.random().toString(36).substring(2, 9);
    const newDrawing: IDrawing = {
      id,
      type,
      name: `${type.toUpperCase()} ${this.drawings().length + 1}`,
      symbol,
      points: JSON.parse(JSON.stringify(points)),
      style: {
        strokeColor: '#2962ff',
        strokeWidth: 2,
        fillColor: 'rgba(41, 98, 255, 0.15)',
        ...customStyle
      },
      selected: true,
      locked: false,
      visible: true,
      zIndex: this.drawings().length + 1,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      extraProps,
    };

    // Deselect other drawings and select the new one
    const updated = this.drawings().map(d => ({ ...d, selected: false }));
    updated.push(newDrawing);
    this.drawings.set(updated);
    this.selectedDrawingId.set(id);

    this.saveToStorage();
    return newDrawing;
  }

  public updateDrawingPoints(id: string, points: ILogicalPoint[]): void {
    const updated = this.drawings().map(d => {
      if (d.id === id) {
        return { ...d, points: JSON.parse(JSON.stringify(points)), updatedAt: Date.now() };
      }
      return d;
    });
    this.drawings.set(updated);
    this.saveToStorage();
  }

  public updateDrawingStyle(id: string, styleUpdates: Partial<IDrawing['style']>): void {
    this.pushHistory();
    const updated = this.drawings().map(d => {
      if (d.id === id) {
        return { ...d, style: { ...d.style, ...styleUpdates }, updatedAt: Date.now() };
      }
      return d;
    });
    this.drawings.set(updated);
    this.saveToStorage();
  }

  public selectDrawing(id: string | null): void {
    this.selectedDrawingId.set(id);
    const updated = this.drawings().map(d => ({
      ...d,
      selected: d.id === id
    }));
    this.drawings.set(updated);
  }

  public toggleLock(id: string): void {
    const updated = this.drawings().map(d => {
      if (d.id === id) return { ...d, locked: !d.locked };
      return d;
    });
    this.drawings.set(updated);
    this.saveToStorage();
  }

  public updateDrawingExtraProps(id: string, extraProps: Record<string, any>): void {
    const updated = this.drawings().map(d =>
      d.id === id ? { ...d, extraProps: { ...(d.extraProps || {}), ...extraProps } } : d
    );
    this.drawings.set(updated);
    this.saveToStorage();
  }

  public toggleMagnet(): void {
    this.magnetMode.update(v => !v);
  }

  public toggleStayInDrawingMode(): void {
    this.stayInDrawingMode.update(v => !v);
  }

  public toggleLockAll(): void {
    this.lockAllDrawings.update(v => !v);
  }

  public toggleHideAll(): void {
    this.hideAllDrawings.update(v => !v);
  }

  public toggleFavoriteTool(type: string): void {
    const set = new Set(this.favoriteTools());
    if (set.has(type)) set.delete(type);
    else set.add(type);
    this.favoriteTools.set(Array.from(set));
  }

  public toggleVisibility(id: string): void {
    const updated = this.drawings().map(d => {
      if (d.id === id) return { ...d, visible: !d.visible };
      return d;
    });
    this.drawings.set(updated);
    this.saveToStorage();
  }

  public deleteDrawing(id: string): void {
    this.pushHistory();
    const updated = this.drawings().filter(d => d.id !== id);
    this.drawings.set(updated);
    if (this.selectedDrawingId() === id) {
      this.selectedDrawingId.set(null);
    }
    this.saveToStorage();
  }

  public clearAll(symbol?: string): void {
    this.pushHistory();
    if (symbol) {
      this.drawings.set(this.drawings().filter(d => d.symbol !== symbol));
    } else {
      this.drawings.set([]);
    }
    this.selectedDrawingId.set(null);
    this.saveToStorage();
  }

  public undo(): void {
    if (this.undoStack.length === 0) return;
    const current = JSON.parse(JSON.stringify(this.drawings()));
    this.redoStack.push(current);
    const previous = this.undoStack.pop()!;
    this.drawings.set(previous);
    this.updateHistorySignals();
    this.saveToStorage();
  }

  public redo(): void {
    if (this.redoStack.length === 0) return;
    const current = JSON.parse(JSON.stringify(this.drawings()));
    this.undoStack.push(current);
    const next = this.redoStack.pop()!;
    this.drawings.set(next);
    this.updateHistorySignals();
    this.saveToStorage();
  }

  private saveToStorage(): void {
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(this.drawings()));
    } catch (e) {
      console.warn('[DrawingStateService] Failed to persist drawings to LocalStorage', e);
    }
  }

  private loadFromStorage(): void {
    try {
      const data = localStorage.getItem(this.STORAGE_KEY);
      if (data) {
        this.drawings.set(JSON.parse(data));
      }
    } catch (e) {
      console.warn('[DrawingStateService] Failed to load drawings from LocalStorage', e);
    }
  }
}
