export interface CanvasBackingSize {
  backingWidth: number;
  backingHeight: number;
  dpr: number;
}

export interface CandlePixelGeometry {
  wickX: number;
  bodyX: number;
  bodyWidth: number;
}

export function computeCanvasBackingSize(
  cssWidth: number,
  cssHeight: number,
  devicePixelRatio: number
): CanvasBackingSize {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return {
    backingWidth: Math.max(1, Math.round(cssWidth * dpr)),
    backingHeight: Math.max(1, Math.round(cssHeight * dpr)),
    dpr,
  };
}

/**
 * Snaps a CSS coordinate to the nearest whole device pixel boundary (for fillRect & text).
 */
export function snapToDevicePixel(coord: number, dpr: number = 1): number {
  const safeDpr = dpr > 0 ? dpr : 1;
  return Math.round(coord * safeDpr) / safeDpr;
}

/**
 * Snaps a 1-device-pixel stroke coordinate to the center of a device pixel.
 */
export function snapStrokeToDevicePixel(coord: number, dpr: number = 1): number {
  const safeDpr = dpr > 0 ? dpr : 1;
  return (Math.round(coord * safeDpr - 0.5) + 0.5) / safeDpr;
}

/**
 * Computes crisp device-pixel-aligned wick and body geometry so wicks are centered on bodies.
 */
export function computeCandleGeometry(
  centerX: number,
  rawBodyWidth: number,
  dpr: number = 1
): CandlePixelGeometry {
  const safeDpr = dpr > 0 ? dpr : 1;
  let devWidth = Math.max(1, Math.round(rawBodyWidth * safeDpr));
  // Prefer odd device-pixel width >= 3 so 1-device-px wick sits dead-center
  if (devWidth >= 3 && devWidth % 2 === 0) {
    devWidth -= 1;
  }
  const centerDev = Math.round(centerX * safeDpr);
  const halfDev = Math.floor(devWidth / 2);
  return {
    wickX: (centerDev + 0.5) / safeDpr,
    bodyX: (centerDev - halfDev) / safeDpr,
    bodyWidth: devWidth / safeDpr,
  };
}
