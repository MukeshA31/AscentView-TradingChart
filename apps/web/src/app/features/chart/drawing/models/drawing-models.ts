export interface ILogicalPoint {
  time: number;  // Epoch milliseconds or bar timestamp
  price: number; // Asset price level
}

export type DrawingType =
  // Lines, Channels & Pitchforks
  | 'trendline' | 'ray' | 'info_line' | 'extended_line' | 'trend_angle'
  | 'horizontal' | 'horizontal_ray' | 'vertical' | 'crossline'
  | 'parallel_channel' | 'regression_trend' | 'flat_channel' | 'disjoint_channel'
  | 'pitchfork' | 'schiff_pitchfork' | 'modified_schiff_pitchfork'
  // Fibonacci & Gann
  | 'fib_retracement' | 'fib_extension' | 'fib_channel' | 'fib_time_zone'
  | 'fib_fan' | 'fib_trend_time' | 'fib_circles' | 'fib_spiral'
  | 'fib_arcs' | 'fib_wedge' | 'pitchfan'
  | 'gann_box' | 'gann_square_fixed' | 'gann_square' | 'gann_fan'
  // Patterns, Elliott Waves & Cycles
  | 'xabcd_pattern' | 'cypher_pattern' | 'head_and_shoulders' | 'abcd_pattern'
  | 'triangle_pattern' | 'three_drives'
  | 'elliott_impulse' | 'elliott_correction' | 'elliott_triangle'
  | 'elliott_double_combo' | 'elliott_triple_combo'
  | 'cyclic_lines' | 'time_cycles' | 'sine_line'
  // Forecasting, Volume-Based & Measurers
  | 'long_position' | 'short_position' | 'position_forecast' | 'bars_pattern'
  | 'ghost_feed' | 'sector'
  | 'anchored_vwap' | 'fixed_volume_profile' | 'anchored_volume_profile'
  | 'price_range' | 'date_range' | 'date_price_range'
  // Brushes, Arrows & Shapes
  | 'brush' | 'highlighter'
  | 'arrow_marker' | 'arrow' | 'arrow_up' | 'arrow_down'
  | 'rectangle' | 'rotated_rectangle' | 'path' | 'circle' | 'ellipse'
  | 'polyline' | 'triangle' | 'arc' | 'curve' | 'double_curve'
  // Text, Notes, Content & Stamps
  | 'text' | 'note' | 'price_note' | 'pin' | 'table'
  | 'callout' | 'comment' | 'price_label' | 'signpost' | 'flag_mark'
  | 'image_marker' | 'post_marker' | 'idea_marker' | 'sticker';

export interface DrawingStyle {
  strokeColor: string;
  strokeWidth: number;
  lineDash?: number[];
  fillColor?: string;
  fillOpacity?: number;
  textColor?: string;
  fontSize?: number;
  text?: string;
}

export interface IDrawing {
  id: string;
  type: DrawingType;
  name: string;
  symbol: string;
  points: ILogicalPoint[];
  style: DrawingStyle;
  selected: boolean;
  locked: boolean;
  visible: boolean;
  zIndex: number;
  createdAt: number;
  updatedAt: number;
  extraProps?: Record<string, any>;
}

export interface HitTestResult {
  hit: boolean;
  drawing: IDrawing | null;
  anchorIndex: number | null;
}
