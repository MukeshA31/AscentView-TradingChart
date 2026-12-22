import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthStateService } from '../../../../core/auth/auth-state.service';
import {
  ICustomIndicatorDefinition,
  IIndicatorInstance,
  IIndicatorStyleConfig,
  IIndicatorTemplate,
  IndicatorType,
} from '../models/indicator-models';
import { IndicatorRegistry } from '../engine/indicator-registry';
import { ICandle } from '../../models/chart-models';

const INDICATORS_STORAGE_KEY = 'ascentview_indicators_v1';
const FAVORITE_IND_KEY = 'ascentview_favorite_indicators_v1';
const RECENT_IND_KEY = 'ascentview_recent_indicators_v1';
const TEMPLATES_KEY = 'ascentview_indicator_templates_v1';
const CUSTOM_IND_KEY = 'ascentview_custom_indicators_v1';

@Injectable({
  providedIn: 'root'
})
export class IndicatorStateService {
  private readonly http = inject(HttpClient, { optional: true });
  private readonly authState = inject(AuthStateService, { optional: true });
  private readonly apiBase = 'http://localhost:4000/api/v1/indicators';

  readonly activePaneId = signal<string>('pane-0');
  private readonly allIndicators = signal<IIndicatorInstance[]>([]);

  // Active pane's indicator instances (preserves full backward compatibility)
  readonly activeIndicators = computed(() => {
    const pane = this.activePaneId();
    return this.allIndicators().filter(i => (i.paneId || 'pane-0') === pane);
  });

  readonly selectedIndicatorId = signal<string | null>(null);
  readonly editingSettingsIndicatorId = signal<string | null>(null);

  readonly overlays = computed(() => this.activeIndicators().filter(i => i.isOverlay));
  readonly subPanes = computed(() => this.activeIndicators().filter(i => !i.isOverlay));

  readonly favoriteIndicatorTypes = signal<string[]>([]);
  readonly recentIndicatorTypes = signal<string[]>([]);
  readonly savedTemplates = signal<IIndicatorTemplate[]>([]);
  readonly customDefinitions = signal<ICustomIndicatorDefinition[]>([]);

  constructor() {
    this.loadFromStorage();
    if (this.authState) {
      effect(() => {
        if (this.authState?.isAuthenticated()) {
          this.loadCustomDefinitions();
        }
      });
    } else {
      this.loadCustomDefinitions();
    }
  }

  public setActivePane(paneId: string): void {
    this.activePaneId.set(paneId || 'pane-0');
  }

  public static readonly MAX_INSTANCES_PER_TYPE = 10;
  private static readonly MULTI_INSTANCE_COLORS = [
    '#D1A450', '#2962FF', '#34A878', '#E91E63', '#9C27B0',
    '#00BCD4', '#FF9800', '#8BC34A', '#FF5722', '#607D8B',
  ];

  public getIndicatorsForPane(paneId: string): IIndicatorInstance[] {
    return this.allIndicators().filter(i => (i.paneId || 'pane-0') === paneId);
  }

  public getTypeCountInPane(type: IndicatorType, paneId?: string): number {
    const targetPane = paneId || this.activePaneId();
    return this.allIndicators().filter(
      i => (i.paneId || 'pane-0') === targetPane && i.type === type
    ).length;
  }

  public addIndicator(
    type: IndicatorType,
    defaultInputs?: Record<string, any>,
    paneId?: string
  ): IIndicatorInstance | null {
    const executor = IndicatorRegistry.get(type);
    if (!executor) throw new Error(`Unknown indicator type: ${type}`);

    const targetPane = paneId || this.activePaneId();
    const existingCount = this.getTypeCountInPane(type, targetPane);
    if (existingCount >= IndicatorStateService.MAX_INSTANCES_PER_TYPE) {
      return null;
    }

    const meta = executor.metadata;
    const id = 'ind_' + Math.random().toString(36).substring(2, 9);

    const styles: Record<string, IIndicatorStyleConfig> = {};
    meta.styles.forEach((s, idx) => {
      const cycledColor =
        existingCount > 0 && idx === 0
          ? IndicatorStateService.MULTI_INSTANCE_COLORS[
              existingCount % IndicatorStateService.MULTI_INSTANCE_COLORS.length
            ]
          : s.defaultColor;
      styles[s.id] = {
        color: cycledColor,
        lineWidth: s.defaultWidth,
        lineStyle: s.lineStyle || 'solid',
        plotType: s.plotType || 'line',
        visible: true,
      };
    });

    const instanceName = existingCount > 0 ? `${meta.shortName} #${existingCount + 1}` : meta.shortName;

    const instance: IIndicatorInstance = {
      id,
      paneId: targetPane,
      type,
      name: instanceName,
      visible: true,
      isOverlay: meta.isOverlay,
      inputs: defaultInputs ? { ...meta.defaultInputs, ...defaultInputs } : { ...meta.defaultInputs },
      styles,
      referenceLevels: meta.referenceLevels ? [...meta.referenceLevels] : undefined,
      updatedAt: Date.now()
    };

    this.allIndicators.update(current => [...current, instance]);
    this.recordRecentIndicator(type);
    this.saveToStorage();
    return instance;
  }

  public addCustomIndicatorToChart(
    def: ICustomIndicatorDefinition,
    paneId?: string
  ): IIndicatorInstance {
    const id = 'ind_' + Math.random().toString(36).substring(2, 9);
    const targetPane = paneId || this.activePaneId();

    const inputs: Record<string, any> = {};
    def.inputs.forEach(inp => {
      inputs[inp.id] = inp.defaultValue;
    });

    const styles: Record<string, IIndicatorStyleConfig> = {};
    def.plots.forEach(p => {
      styles[p.id] = {
        color: p.color,
        lineWidth: p.lineWidth,
        plotType: p.plotType,
        lineStyle: 'solid',
        visible: true,
      };
    });

    const instance: IIndicatorInstance = {
      id,
      paneId: targetPane,
      type: 'custom',
      name: def.shortName || def.name,
      visible: true,
      isOverlay: def.isOverlay,
      inputs,
      styles,
      referenceLevels: [...def.referenceLevels],
      customFormulaId: def.id,
      customDefinition: { ...def },
      updatedAt: Date.now(),
    };

    this.allIndicators.update(current => [...current, instance]);
    this.saveToStorage();
    return instance;
  }

  public removeIndicator(id: string): void {
    this.allIndicators.update(current => current.filter(i => i.id !== id));
    if (this.selectedIndicatorId() === id) this.selectedIndicatorId.set(null);
    if (this.editingSettingsIndicatorId() === id) this.editingSettingsIndicatorId.set(null);
    this.saveToStorage();
  }

  public toggleVisibility(id: string): void {
    this.allIndicators.update(current =>
      current.map(i => (i.id === id ? { ...i, visible: !i.visible, updatedAt: Date.now() } : i))
    );
    this.saveToStorage();
  }

  public updateInputs(id: string, inputs: Record<string, any>): void {
    this.allIndicators.update(current =>
      current.map(i =>
        i.id === id ? { ...i, inputs: { ...i.inputs, ...inputs }, cachedResult: undefined, updatedAt: Date.now() } : i
      )
    );
    this.saveToStorage();
  }

  public updateStyles(id: string, styles: Record<string, IIndicatorStyleConfig>): void {
    this.allIndicators.update(current =>
      current.map(i => (i.id === id ? { ...i, styles: { ...i.styles, ...styles }, updatedAt: Date.now() } : i))
    );
    this.saveToStorage();
  }

  public updateInstanceConfig(
    id: string,
    patch: Partial<Pick<IIndicatorInstance, 'inputs' | 'styles' | 'visible' | 'referenceLevels' | 'visibleTimeframes'>>
  ): void {
    this.allIndicators.update(current =>
      current.map(i => {
        if (i.id !== id) return i;
        return {
          ...i,
          ...patch,
          inputs: patch.inputs ? { ...i.inputs, ...patch.inputs } : i.inputs,
          styles: patch.styles ? { ...i.styles, ...patch.styles } : i.styles,
          cachedResult: patch.inputs ? undefined : i.cachedResult,
          updatedAt: Date.now(),
        };
      })
    );
    this.saveToStorage();
  }

  public resetIndicatorToDefaults(id: string): void {
    const inst = this.allIndicators().find(i => i.id === id);
    if (!inst) return;
    if (inst.type === 'custom' && inst.customDefinition) {
      const inputs: Record<string, any> = {};
      inst.customDefinition.inputs.forEach(inp => (inputs[inp.id] = inp.defaultValue));
      const styles: Record<string, IIndicatorStyleConfig> = {};
      inst.customDefinition.plots.forEach(p => {
        styles[p.id] = { color: p.color, lineWidth: p.lineWidth, plotType: p.plotType, lineStyle: 'solid', visible: true };
      });
      this.updateInstanceConfig(id, { inputs, styles, referenceLevels: [...inst.customDefinition.referenceLevels] });
      return;
    }

    const executor = IndicatorRegistry.get(inst.type);
    if (!executor) return;
    const styles: Record<string, IIndicatorStyleConfig> = {};
    executor.metadata.styles.forEach(s => {
      styles[s.id] = { color: s.defaultColor, lineWidth: s.defaultWidth, lineStyle: s.lineStyle || 'solid', plotType: s.plotType || 'line', visible: true };
    });
    this.updateInstanceConfig(id, {
      inputs: { ...executor.metadata.defaultInputs },
      styles,
      referenceLevels: executor.metadata.referenceLevels ? [...executor.metadata.referenceLevels] : undefined,
    });
  }

  public moveIndicator(id: string, direction: -1 | 1): void {
    this.allIndicators.update(current => {
      const idx = current.findIndex(i => i.id === id);
      if (idx === -1) return current;
      const target = idx + direction;
      if (target < 0 || target >= current.length) return current;
      const copy = [...current];
      [copy[idx], copy[target]] = [copy[target], copy[idx]];
      return copy;
    });
    this.saveToStorage();
  }

  public computeAll(candles: ICandle[]): void {
    if (!candles || candles.length === 0) return;

    this.allIndicators.update(current =>
      current.map(instance => {
        const res = IndicatorRegistry.calculate(instance, candles);
        return {
          ...instance,
          cachedResult: res || undefined
        };
      })
    );
  }

  // --- Favorites, Recents & Templates ---
  public toggleFavoriteIndicator(type: string): void {
    const set = new Set(this.favoriteIndicatorTypes());
    if (set.has(type)) set.delete(type);
    else set.add(type);
    const next = Array.from(set);
    this.favoriteIndicatorTypes.set(next);
    this.safeSetStorage(FAVORITE_IND_KEY, next);
  }

  public isFavoriteIndicator(type: string): boolean {
    return this.favoriteIndicatorTypes().includes(type);
  }

  private recordRecentIndicator(type: string): void {
    const next = [type, ...this.recentIndicatorTypes().filter(t => t !== type)].slice(0, 8);
    this.recentIndicatorTypes.set(next);
    this.safeSetStorage(RECENT_IND_KEY, next);
  }

  public saveTemplate(name: string, instance: IIndicatorInstance): IIndicatorTemplate {
    const tpl: IIndicatorTemplate = {
      id: 'tpl_' + Math.random().toString(36).substring(2, 9),
      name: name.trim() || `${instance.name} Preset`,
      type: instance.type,
      inputs: { ...instance.inputs },
      styles: JSON.parse(JSON.stringify(instance.styles)),
      referenceLevels: instance.referenceLevels ? [...instance.referenceLevels] : undefined,
      createdAt: Date.now(),
    };
    this.savedTemplates.update(curr => [tpl, ...curr]);
    this.safeSetStorage(TEMPLATES_KEY, this.savedTemplates());
    return tpl;
  }

  public applyTemplate(tpl: IIndicatorTemplate, paneId?: string): IIndicatorInstance | null {
    const inst = this.addIndicator(tpl.type, tpl.inputs, paneId);
    if (!inst) return null;
    this.updateInstanceConfig(inst.id, {
      styles: JSON.parse(JSON.stringify(tpl.styles)),
      referenceLevels: tpl.referenceLevels ? [...tpl.referenceLevels] : undefined,
    });
    return inst;
  }

  public deleteTemplate(id: string): void {
    this.savedTemplates.update(curr => curr.filter(t => t.id !== id));
    this.safeSetStorage(TEMPLATES_KEY, this.savedTemplates());
  }

  // --- Custom Indicator Persistence (Backend + LocalStorage Sync) ---
  public loadCustomDefinitions(): void {
    if (!this.http) return;
    if (this.authState && !this.authState.isAuthenticated()) return;
    this.http.get<ICustomIndicatorDefinition[]>(`${this.apiBase}/custom`).subscribe({
      next: (list) => {
        if (Array.isArray(list)) {
          this.customDefinitions.set(list);
          this.safeSetStorage(CUSTOM_IND_KEY, list);
        }
      },
      error: () => {
        // Keep localStorage copy offline
      }
    });
  }

  public saveCustomIndicator(
    payload: Omit<ICustomIndicatorDefinition, 'id' | 'version' | 'createdAt' | 'updatedAt'> & { id?: string }
  ): ICustomIndicatorDefinition {
    const now = Date.now();
    const def: ICustomIndicatorDefinition = {
      ...payload,
      id: payload.id || `cust_${now}_${Math.random().toString(36).slice(2, 7)}`,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    const exists = this.customDefinitions().some(d => d.id === def.id);
    if (exists) {
      return this.updateCustomIndicator(def.id, def) || def;
    }

    this.customDefinitions.update(curr => [def, ...curr]);
    this.safeSetStorage(CUSTOM_IND_KEY, this.customDefinitions());

    this.http?.post<ICustomIndicatorDefinition>(`${this.apiBase}/custom`, def).subscribe({
      next: (saved) => {
        const merged: ICustomIndicatorDefinition = {
          ...def,
          ...saved,
          engineType: saved?.engineType || def.engineType,
          pineScript: saved?.pineScript || def.pineScript,
          inputs: Array.isArray(saved?.inputs) && saved.inputs.length > 0 ? saved.inputs : def.inputs,
        };
        this.customDefinitions.update(curr => curr.map(d => (d.id === def.id ? merged : d)));
        this.safeSetStorage(CUSTOM_IND_KEY, this.customDefinitions());
      },
      error: () => {}
    });

    return def;
  }

  public updateCustomIndicator(
    id: string,
    patch: Partial<ICustomIndicatorDefinition>
  ): ICustomIndicatorDefinition | null {
    const existing = this.customDefinitions().find(d => d.id === id);
    if (!existing) return null;

    const updatedItem: ICustomIndicatorDefinition = {
      ...existing,
      ...patch,
      id: existing.id,
      version: existing.version + 1,
      updatedAt: Date.now(),
    };

    this.customDefinitions.update(curr => curr.map(d => (d.id === id ? updatedItem : d)));
    this.safeSetStorage(CUSTOM_IND_KEY, this.customDefinitions());

    this.allIndicators.update(curr =>
      curr.map(inst =>
        inst.customFormulaId === id
          ? { ...inst, name: updatedItem.shortName || updatedItem.name, customDefinition: { ...updatedItem }, cachedResult: undefined, updatedAt: Date.now() }
          : inst
      )
    );
    this.saveToStorage();
    this.http?.put<ICustomIndicatorDefinition>(`${this.apiBase}/custom/${encodeURIComponent(id)}`, updatedItem).subscribe({ error: () => {} });
    return updatedItem;
  }

  public duplicateCustomIndicator(id: string): ICustomIndicatorDefinition | null {
    const src = this.customDefinitions().find(d => d.id === id);
    if (!src) return null;
    const now = Date.now();
    const copy: ICustomIndicatorDefinition = {
      ...JSON.parse(JSON.stringify(src)),
      id: `cust_${now}_${Math.random().toString(36).slice(2, 7)}`,
      name: `${src.name} (Copy)`,
      shortName: `${src.shortName}_2`,
      version: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.customDefinitions.update(curr => [copy, ...curr]);
    this.safeSetStorage(CUSTOM_IND_KEY, this.customDefinitions());
    this.http?.post<ICustomIndicatorDefinition>(`${this.apiBase}/custom/${encodeURIComponent(id)}/duplicate`, {}).subscribe({ error: () => {} });
    return copy;
  }

  public deleteCustomIndicator(id: string): void {
    this.customDefinitions.update(curr => curr.filter(d => d.id !== id));
    this.safeSetStorage(CUSTOM_IND_KEY, this.customDefinitions());
    this.allIndicators.update(curr => curr.filter(inst => inst.customFormulaId !== id));
    this.saveToStorage();
    this.http?.delete(`${this.apiBase}/custom/${encodeURIComponent(id)}`).subscribe({ error: () => {} });
  }

  private safeSetStorage(key: string, value: unknown): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  private saveToStorage(): void {
    const toSave = this.allIndicators().map(i => ({
      id: i.id,
      paneId: i.paneId || 'pane-0',
      type: i.type,
      name: i.name,
      visible: i.visible,
      isOverlay: i.isOverlay,
      inputs: i.inputs,
      styles: i.styles,
      referenceLevels: i.referenceLevels,
      visibleTimeframes: i.visibleTimeframes,
      customFormulaId: i.customFormulaId,
      customDefinition: i.customDefinition,
      updatedAt: i.updatedAt
    }));
    this.safeSetStorage(INDICATORS_STORAGE_KEY, toSave);
  }

  private loadFromStorage(): void {
    try {
      const fav = localStorage.getItem(FAVORITE_IND_KEY);
      if (fav) this.favoriteIndicatorTypes.set(JSON.parse(fav));
      const rec = localStorage.getItem(RECENT_IND_KEY);
      if (rec) this.recentIndicatorTypes.set(JSON.parse(rec));
      const tpl = localStorage.getItem(TEMPLATES_KEY);
      if (tpl) this.savedTemplates.set(JSON.parse(tpl));
      const cust = localStorage.getItem(CUSTOM_IND_KEY);
      if (cust) this.customDefinitions.set(JSON.parse(cust));

      const data = localStorage.getItem(INDICATORS_STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data) as IIndicatorInstance[];
        const hasPane0 = parsed.some(i => i.paneId === 'pane-0');
        const normalized = hasPane0
          ? parsed
          : parsed.map(i => (i.paneId === 'pane-1' || !i.paneId ? { ...i, paneId: 'pane-0' } : i));
        this.allIndicators.set(normalized);
      } else {
        this.addIndicator('ema', { length: 20 });
      }
    } catch (e) {
      console.warn('[IndicatorStateService] Failed to load indicators from LocalStorage', e);
    }
  }
}
