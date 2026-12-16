import { GeometryMath } from './engine/geometry-math';
import { DrawingStateService } from './services/drawing-state.service';
import { TestBed } from '@angular/core/testing';
import { DrawingToolRegistry } from './engine/drawing-registry';
import { LEFT_DOCK_GROUPS } from '../../../layout/left-dock.palette';
import { TOOL_ICONS } from '../../../layout/left-dock.icons';
import { CoordinateTransformer } from '../engine/coordinate-transformer';

describe('Drawing Engine Geometry & State', () => {
  let service: DrawingStateService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(DrawingStateService);
  });

  describe('GeometryMath', () => {
    it('calculates distance to line segment accurately', () => {
      // Line from (0, 0) to (100, 0)
      // Point at (50, 10) -> distance should be exactly 10
      const d1 = GeometryMath.distanceToSegment(50, 10, 0, 0, 100, 0);
      expect(d1).toBe(10);

      // Point beyond end (110, 0) -> distance should be 10 to (100, 0)
      const d2 = GeometryMath.distanceToSegment(110, 0, 0, 0, 100, 0);
      expect(d2).toBe(10);
    });

    it('calculates point in rectangle accurately', () => {
      expect(GeometryMath.pointInRect(50, 50, 0, 0, 100, 100)).toBe(true);
      expect(GeometryMath.pointInRect(150, 50, 0, 0, 100, 100)).toBe(false);
    });
  });

  describe('DrawingToolRegistry', () => {
    it('registers essential drawing tools', () => {
      const tools = DrawingToolRegistry.getAll().map(t => t.type);
      expect(tools).toContain('trendline');
      expect(tools).toContain('horizontal');
      expect(tools).toContain('ray');
      expect(tools).toContain('rectangle');
      expect(tools).toContain('fib_retracement');
      expect(tools).toContain('long_position');
    });

    it('registers every drawing tool defined in LEFT_DOCK_GROUPS plus sticker and date_price_range', () => {
      const registeredTypes = new Set(DrawingToolRegistry.getAll().map(t => t.type));
      const paletteToolIds = LEFT_DOCK_GROUPS.flatMap(group =>
        group.items.map(item => item.id)
      );
      const missing = [...paletteToolIds, 'sticker', 'date_price_range'].filter(
        toolId => !registeredTypes.has(toolId)
      );
      expect(missing).toEqual([]);

      const missingIcons = paletteToolIds.filter(toolId => !TOOL_ICONS[toolId]);
      expect(missingIcons).toEqual([]);
    });
  });

  describe('DrawingStateService', () => {
    it('adds drawing and supports undo/redo stack', () => {
      expect(service.drawings().length).toBe(0);
      expect(service.canUndo()).toBe(false);

      const d1 = service.addDrawing('trendline', 'NSE:RELIANCE', [
        { time: 1000, price: 2500 },
        { time: 2000, price: 2600 }
      ]);

      expect(service.drawings().length).toBe(1);
      expect(service.selectedDrawingId()).toBe(d1.id);
      expect(service.canUndo()).toBe(true);

      // Undo removes the drawing
      service.undo();
      expect(service.drawings().length).toBe(0);
      expect(service.canRedo()).toBe(true);

      // Redo restores the drawing
      service.redo();
      expect(service.drawings().length).toBe(1);
      expect(service.drawings()[0].id).toBe(d1.id);
    });

    it('toggles lock and visibility state', () => {
      const d = service.addDrawing('horizontal', 'NSE:RELIANCE', [{ time: 1000, price: 2500 }]);
      expect(d.locked).toBe(false);
      expect(d.visible).toBe(true);

      service.toggleLock(d.id);
      expect(service.drawings()[0].locked).toBe(true);

      service.toggleVisibility(d.id);
      expect(service.drawings()[0].visible).toBe(false);
    });

    it('deletes selected drawing', () => {
      const d = service.addDrawing('rectangle', 'NSE:RELIANCE', [
        { time: 1000, price: 2500 },
        { time: 2000, price: 2700 }
      ]);
      expect(service.drawings().length).toBe(1);

      service.deleteDrawing(d.id);
      expect(service.drawings().length).toBe(0);
      expect(service.selectedDrawingId()).toBeNull();
    });

    it('toggles magnet, stayInDrawingMode, lockAllDrawings, hideAllDrawings, and supports extraProps', () => {
      expect(service.magnetMode()).toBe(false);
      service.toggleMagnet();
      expect(service.magnetMode()).toBe(true);

      expect(service.stayInDrawingMode()).toBe(false);
      service.toggleStayInDrawingMode();
      expect(service.stayInDrawingMode()).toBe(true);

      expect(service.lockAllDrawings()).toBe(false);
      service.toggleLockAll();
      expect(service.lockAllDrawings()).toBe(true);

      expect(service.hideAllDrawings()).toBe(false);
      service.toggleHideAll();
      expect(service.hideAllDrawings()).toBe(true);

      const sticker = service.addDrawing('sticker', 'NSE:RELIANCE', [{ time: 1000, price: 100 }], {}, {
        text: '🚀',
      });
      expect(sticker.extraProps?.['text']).toBe('🚀');
    });
  });

  describe('CoordinateTransformer indexed & invertScale', () => {
    const transform = {
      width: 800,
      height: 400,
      minPrice: 100,
      maxPrice: 200,
      basePrice: 100,
      scrollOffset: 0,
      verticalZoom: 1,
    };

    it('maps prices linearly in indexed mode and round-trips screenYToPrice', () => {
      const ct = new CoordinateTransformer(transform, 10, 'indexed', false);
      expect(ct.priceToScreenY(200)).toBeCloseTo(0, 4);
      expect(ct.priceToScreenY(100)).toBeCloseTo(400, 4);
      expect(ct.priceToScreenY(150)).toBeCloseTo(200, 4);
      expect(ct.screenYToPrice(200)).toBeCloseTo(150, 4);
    });

    it('flips Y coordinates when invertScale is true and round-trips screenYToPrice', () => {
      const ct = new CoordinateTransformer(transform, 10, 'normal', true);
      expect(ct.priceToScreenY(200)).toBeCloseTo(400, 4);
      expect(ct.priceToScreenY(100)).toBeCloseTo(0, 4);
      expect(ct.screenYToPrice(400)).toBeCloseTo(200, 4);
      expect(ct.screenYToPrice(0)).toBeCloseTo(100, 4);
    });
  });
});
