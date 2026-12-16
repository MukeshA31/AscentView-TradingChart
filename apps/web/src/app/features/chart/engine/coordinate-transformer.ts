import { ScaleMode, ViewportTransform } from '../models/chart-models';

export class CoordinateTransformer {
  constructor(
    private transform: ViewportTransform,
    private barSpacing: number,
    private scaleMode: ScaleMode = 'normal',
    private invertScale: boolean = false
  ) {}

  public update(transform: ViewportTransform, barSpacing: number, scaleMode: ScaleMode, invertScale: boolean = false): void {
    this.transform = transform;
    this.barSpacing = barSpacing;
    this.scaleMode = scaleMode;
    this.invertScale = invertScale;
  }

  /**
   * Translates bar index to screen X coordinate (X=0 is left, X=width is right)
   */
  public indexToScreenX(barIndex: number, totalBars: number): number {
    const fromRight = totalBars - 1 - barIndex;
    return this.transform.width - (fromRight + this.transform.scrollOffset) * this.barSpacing;
  }

  /**
   * Translates screen X coordinate to closest bar index
   */
  public screenXToIndex(screenX: number, totalBars: number): number {
    const fromRightPixels = this.transform.width - screenX;
    const barsFromRight = Math.round(fromRightPixels / this.barSpacing - this.transform.scrollOffset);
    return totalBars - 1 - barsFromRight;
  }

  /**
   * Translates screen X coordinate to continuous fractional bar index for smooth sub-pixel drawing placement/dragging
   */
  public screenXToExactIndex(screenX: number, totalBars: number): number {
    const fromRightPixels = this.transform.width - screenX;
    return totalBars - 1 - (fromRightPixels / this.barSpacing - this.transform.scrollOffset);
  }

  /**
   * Translates price level to screen Y coordinate (Inverted Y: 0 at top, height at bottom)
   */
  public priceToScreenY(price: number): number {
    const { minPrice, maxPrice, height, basePrice } = this.transform;
    if (maxPrice === minPrice) return height / 2;

    let ratio = 0.5;
    if (this.scaleMode === 'logarithmic') {
      const minLog = Math.log(Math.max(0.0001, minPrice));
      const maxLog = Math.log(Math.max(0.0001, maxPrice));
      const priceLog = Math.log(Math.max(0.0001, price));
      ratio = (priceLog - minLog) / (maxLog - minLog);
    } else if ((this.scaleMode === 'percentage' || this.scaleMode === 'indexed') && basePrice > 0) {
      const minPct = ((minPrice - basePrice) / basePrice) * 100;
      const maxPct = ((maxPrice - basePrice) / basePrice) * 100;
      const pricePct = ((price - basePrice) / basePrice) * 100;
      ratio = (pricePct - minPct) / (maxPct - minPct);
    } else {
      ratio = (price - minPrice) / (maxPrice - minPrice);
    }

    return this.invertScale ? ratio * height : height - ratio * height;
  }

  /**
   * Translates screen Y coordinate back to price level
   */
  public screenYToPrice(screenY: number): number {
    const { minPrice, maxPrice, height, basePrice } = this.transform;
    const fraction = this.invertScale ? screenY / height : (height - screenY) / height;

    if (this.scaleMode === 'logarithmic') {
      const minLog = Math.log(Math.max(0.0001, minPrice));
      const maxLog = Math.log(Math.max(0.0001, maxPrice));
      return Math.exp(minLog + fraction * (maxLog - minLog));
    }

    if ((this.scaleMode === 'percentage' || this.scaleMode === 'indexed') && basePrice > 0) {
      const minPct = ((minPrice - basePrice) / basePrice) * 100;
      const maxPct = ((maxPrice - basePrice) / basePrice) * 100;
      const pct = minPct + fraction * (maxPct - minPct);
      return basePrice * (1 + pct / 100);
    }

    return minPrice + fraction * (maxPrice - minPrice);
  }

  /**
   * Translates volume quantity to screen Y in the bottom volume pane
   */
  public volumeToScreenY(volume: number, maxVolume: number, volumeHeight: number): number {
    if (maxVolume <= 0) return this.transform.height;
    const barHeight = (volume / maxVolume) * volumeHeight;
    return this.transform.height - barHeight;
  }
}
