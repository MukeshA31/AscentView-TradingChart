import { TestBed } from '@angular/core/testing';
import { WorkstationStateService } from './workstation.state';

describe('WorkstationStateService', () => {
  let service: WorkstationStateService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    service = TestBed.inject(WorkstationStateService);
  });

  it('initializes with default active symbol NSE:RELIANCE', () => {
    expect(service.activeSymbol()).toBe('NSE:RELIANCE');
  });

  it('updates timeframe correctly and defaults to 1D', () => {
    expect(service.activeTimeframe()).toBe('D');
    service.setTimeframe('1h');
    expect(service.activeTimeframe()).toBe('1h');
  });

  it('toggles drawing tool selection', () => {
    expect(service.activeDrawingTool()).toBeNull();
    expect(service.isDrawingActive()).toBe(false);

    service.selectDrawingTool('trendline');
    expect(service.activeDrawingTool()).toBe('trendline');
    expect(service.isDrawingActive()).toBe(true);

    // Clicking again deselects it
    service.selectDrawingTool('trendline');
    expect(service.activeDrawingTool()).toBeNull();
    expect(service.isDrawingActive()).toBe(false);

    // Selecting hand tool activates hand mode without activating drawing mode
    service.selectDrawingTool('hand');
    expect(service.activeDrawingTool()).toBe('hand');
    expect(service.isHandActive()).toBe(true);
    expect(service.isDrawingActive()).toBe(false);
  });

  it('toggles light and dark theme', () => {
    expect(service.theme()).toBe('light');
    service.toggleTheme();
    expect(service.theme()).toBe('dark');
    service.toggleTheme();
    expect(service.theme()).toBe('light');
  });

  it('switches directly between all registered themes', () => {
    const expected: Array<['light' | 'pure-white' | 'dark' | 'black' | 'champagne-slate', boolean]> = [
      ['pure-white', false],
      ['black', true],
      ['champagne-slate', true],
      ['light', false],
    ];
    for (const [id, isDark] of expected) {
      service.setTheme(id);
      expect(service.theme()).toBe(id);
      expect(service.isDarkTheme()).toBe(isDark);
      expect(document.documentElement.getAttribute('data-theme')).toBe(id);
    }
  });
});
