export class GeometryMath {
  /**
   * Distance from point (px, py) to line segment (x1, y1) -> (x2, y2)
   */
  public static distanceToSegment(
    px: number, py: number,
    x1: number, y1: number,
    x2: number, y2: number
  ): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;

    if (l2 === 0) {
      return Math.hypot(px - x1, py - y1);
    }

    let t = ((px - x1) * dx + (py - y1) * dy) / l2;
    t = Math.max(0, Math.min(1, t));

    const projX = x1 + t * dx;
    const projY = y1 + t * dy;
    return Math.hypot(px - projX, py - projY);
  }

  /**
   * Distance from point (px, py) to ray starting at (x1, y1) and passing through (x2, y2)
   */
  public static distanceToRay(
    px: number, py: number,
    x1: number, y1: number,
    x2: number, y2: number
  ): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const l2 = dx * dx + dy * dy;

    if (l2 === 0) {
      return Math.hypot(px - x1, py - y1);
    }

    let t = ((px - x1) * dx + (py - y1) * dy) / l2;
    t = Math.max(0, t); // Only forward along the ray

    const projX = x1 + t * dx;
    const projY = y1 + t * dy;
    return Math.hypot(px - projX, py - projY);
  }

  /**
   * Checks if point (px, py) is inside axis-aligned rectangle (x1, y1) to (x2, y2)
   */
  public static pointInRect(
    px: number, py: number,
    x1: number, y1: number,
    x2: number, y2: number
  ): boolean {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    return px >= minX && px <= maxX && py >= minY && py <= maxY;
  }

  /**
   * Distance from point (px, py) to rectangle perimeter
   */
  public static distanceToRectBorder(
    px: number, py: number,
    x1: number, y1: number,
    x2: number, y2: number
  ): number {
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);

    const d1 = GeometryMath.distanceToSegment(px, py, minX, minY, maxX, minY);
    const d2 = GeometryMath.distanceToSegment(px, py, maxX, minY, maxX, maxY);
    const d3 = GeometryMath.distanceToSegment(px, py, maxX, maxY, minX, maxY);
    const d4 = GeometryMath.distanceToSegment(px, py, minX, maxY, minX, minY);

    return Math.min(d1, d2, d3, d4);
  }
}
