export interface ToolIconSpec {
  d: string;
  dashed?: string;
  dots?: [number, number][];
  circles?: [number, number, number][];
  label?: { x: number; y: number; text: string };
}

const DEFAULT_ICON: ToolIconSpec = {
  d: 'M4 20 L20 4',
  dots: [[4, 20], [20, 4]],
};

export const TOOL_ICONS: Record<string, ToolIconSpec> = {
  // 1. LINES, CHANNELS & PITCHFORKS
  trendline: { d: 'M4 19 L20 5', dots: [[4, 19], [20, 5]] },
  ray: { d: 'M4 19 L21 4', dots: [[4, 19], [13, 11]] },
  info_line: { d: 'M4 19 L18 6 M15 14 H21 V20 H15 Z', dots: [[4, 19], [18, 6]] },
  extended_line: { d: 'M2 21 L22 3', dots: [[7, 16.5], [17, 7.5]] },
  trend_angle: { d: 'M4 18 H20 M4 18 L18 6 M11 18 A7 7 0 0 0 9.4 13.4', dots: [[4, 18], [18, 6]] },
  horizontal: { d: 'M2 12 H22', dots: [[12, 12]] },
  horizontal_ray: { d: 'M6 12 H22', dots: [[6, 12]] },
  vertical: { d: 'M12 2 V22', dots: [[12, 12]] },
  crossline: { d: 'M2 12 H22 M12 2 V22', dots: [[12, 12]] },
  parallel_channel: { d: 'M3 16 L18 4 M6 20 L21 8', dashed: 'M4.5 18 L19.5 6', dots: [[3, 16], [18, 4], [13, 14]] },
  regression_trend: { d: 'M3 15 L19 4 M5 19 L21 8', dashed: 'M4 17 L20 6', dots: [[4, 17], [20, 6]] },
  flat_channel: { d: 'M3 7 H21 M4 19 L20 11', dots: [[3, 7], [21, 7], [12, 15]] },
  disjoint_channel: { d: 'M3 14 L20 5 M4 20 L21 15', dots: [[3, 14], [20, 5], [12, 17.5]] },
  pitchfork: { d: 'M4 19 L20 5 M9 8 L20 4 M16 15 L21 10 M9 8 L16 15', dots: [[4, 19], [9, 8], [16, 15]] },
  schiff_pitchfork: { d: 'M4 15 L20 5 M9 7 L20 4 M15 16 L21 10 M9 7 L15 16', dots: [[4, 15], [9, 7], [15, 16]] },
  modified_schiff_pitchfork: { d: 'M5 17 L20 5 M8 6 L20 4 M16 16 L21 11 M8 6 L16 16', dots: [[5, 17], [8, 6], [16, 16]] },

  // 2. FIBONACCI & GANN
  fib_retracement: { d: 'M3 5 H21 M3 10 H21 M3 15 H21 M3 19 H21', dashed: 'M5 19 L19 5', dots: [[5, 19], [19, 5]] },
  fib_extension: { d: 'M3 18 L9 8 L14 14 M10 5 H21 M10 10 H21 M10 17 H21', dots: [[3, 18], [9, 8], [14, 14]] },
  fib_channel: { d: 'M3 13 L16 3 M5 17 L18 7 M7 21 L20 11', dots: [[3, 13], [16, 3], [12, 16]] },
  fib_time_zone: { d: 'M4 3 V21 M7 3 V21 M11 3 V21 M16 3 V21 M21 3 V21', dots: [[4, 12], [7, 12]] },
  fib_fan: { d: 'M4 19 L20 5 M4 19 L20 10 M4 19 L20 15 M20 5 V19', dots: [[4, 19], [20, 5]] },
  fib_trend_time: { d: 'M4 18 L11 8 M11 3 V21 M15 3 V21 M20 3 V21', dots: [[4, 18], [11, 8]] },
  fib_circles: { d: 'M5 17 L13 11', circles: [[12, 12, 4], [12, 12, 8]], dots: [[5, 17], [13, 11]] },
  fib_spiral: { d: 'M12 12 C12 10 14 10 14 12 C14 15 9 15 9 11 C9 6 17 6 17 12 C17 18 7 19 6 12', dots: [[12, 12]] },
  fib_arcs: { d: 'M4 19 L14 9 M8 19 A6 6 0 0 1 20 19 M4 19 A10 10 0 0 1 22 19', dots: [[4, 19], [14, 9]] },
  fib_wedge: { d: 'M4 18 L20 6 M4 18 L20 16 M12 12 A9 9 0 0 1 13 17 M16 9 A13 13 0 0 1 17 17', dots: [[4, 18], [20, 6], [20, 16]] },
  pitchfan: { d: 'M4 19 L19 5 M4 19 L20 11 M4 19 L16 17 M12 8 L16 17', dots: [[4, 19], [12, 8], [16, 17]] },
  gann_box: { d: 'M4 4 H20 V20 H4 Z M4 20 L20 4 M4 4 L20 20 M12 4 V20 M4 12 H20', dots: [[4, 4], [20, 20]] },
  gann_square_fixed: { d: 'M4 4 H20 V20 H4 Z M9.3 4 V20 M14.6 4 V20 M4 9.3 H20 M4 14.6 H20 M4 20 L20 4', dots: [[4, 20], [20, 4]] },
  gann_square: { d: 'M5 5 H19 V19 H5 Z M5 19 L19 5 M5 5 L19 19', dots: [[5, 5], [19, 5], [19, 19], [5, 19]] },
  gann_fan: { d: 'M4 20 L20 4 M4 20 L13 4 M4 20 L20 11 M4 20 L20 16', dots: [[4, 20], [20, 4]] },

  // 3. PATTERNS, ELLIOTT WAVES & CYCLES
  xabcd_pattern: { d: 'M3 17 L8 6 L12 14 L17 5 L21 18', dashed: 'M3 17 L12 14 L21 18', dots: [[3, 17], [8, 6], [12, 14], [17, 5], [21, 18]] },
  cypher_pattern: { d: 'M3 18 L7 6 L12 13 L16 4 L21 15', dashed: 'M3 18 L16 4', dots: [[3, 18], [7, 6], [12, 13], [16, 4], [21, 15]] },
  head_and_shoulders: { d: 'M2 18 L6 11 L9 16 L12 5 L15 16 L18 11 L22 18', dashed: 'M4 16 H20', dots: [[6, 11], [12, 5], [18, 11]] },
  abcd_pattern: { d: 'M4 17 L9 6 L14 15 L20 5', dots: [[4, 17], [9, 6], [14, 15], [20, 5]] },
  triangle_pattern: { d: 'M4 18 L13 5 L20 15 Z', dots: [[4, 18], [13, 5], [20, 15]] },
  three_drives: { d: 'M2 18 L6 11 L9 15 L13 7 L16 12 L21 4', dots: [[6, 11], [13, 7], [21, 4]] },
  elliott_impulse: { d: 'M2 19 L6 12 L9 16 L14 5 L17 11 L22 3', dots: [[6, 12], [9, 16], [14, 5], [17, 11], [22, 3]] },
  elliott_correction: { d: 'M4 7 L10 17 L15 10 L20 19', dots: [[4, 7], [10, 17], [15, 10], [20, 19]] },
  elliott_triangle: { d: 'M3 6 L8 18 L12 8 L16 16 L21 11', dashed: 'M3 6 L21 11 M8 18 L21 11', dots: [[3, 6], [8, 18], [12, 8], [16, 16], [21, 11]] },
  elliott_double_combo: { d: 'M3 17 L9 7 L14 14 L21 5', label: { x: 11, y: 20, text: 'W' } },
  elliott_triple_combo: { d: 'M2 17 L6 8 L10 14 L14 6 L18 13 L22 5', dots: [[6, 8], [14, 6], [22, 5]] },
  cyclic_lines: { d: 'M4 4 V20 M9.3 4 V20 M14.6 4 V20 M20 4 V20', dots: [[4, 20], [9.3, 20], [14.6, 20], [20, 20]] },
  time_cycles: { d: 'M2 17 A5 5 0 0 1 12 17 A5 5 0 0 1 22 17 M7 17 A5 5 0 0 1 17 17', dots: [[7, 17], [17, 17]] },
  sine_line: { d: 'M2 12 C5 4 9 4 12 12 C15 20 19 20 22 12', dots: [[7, 6], [17, 18]] },

  // 4. FORECASTING, VOLUME & MEASURERS
  long_position: { d: 'M4 4 H20 V11 H4 Z M4 11 H20 V20 H4 Z M3 11 H21', dots: [[4, 11], [20, 4]] },
  short_position: { d: 'M4 4 H20 V13 H4 Z M4 13 H20 V20 H4 Z M3 13 H21', dots: [[4, 13], [20, 20]] },
  position_forecast: { d: 'M4 16 L20 6 M4 16 L20 18', dashed: 'M4 16 H20', dots: [[4, 16], [20, 6]] },
  bars_pattern: { d: 'M5 8 V18 M4 10 H6 V15 H4 Z M10 5 V15 M9 7 H11 V13 H9 Z M15 9 V19 M14 11 H16 V16 H14 Z M20 4 V14 M19 6 H21 V11 H19 Z' },
  ghost_feed: { d: 'M6 9 V18 M12 6 V15 M18 10 V19', dashed: 'M5 11 H7 V15 H5 Z M11 8 H13 V12 H11 Z M17 12 H19 V16 H17 Z' },
  sector: { d: 'M12 12 L20 8 A9 9 0 0 0 9 3.5 Z', circles: [[12, 12, 8.5]] },
  anchored_vwap: { d: 'M4 17 Q10 8 15 12 T21 6', dots: [[4, 17]] },
  fixed_volume_profile: { d: 'M5 3 V21 M5 6 H17 M5 9 H13 M5 12 H20 M5 15 H15 M5 18 H11', dots: [[5, 3], [5, 21]] },
  anchored_volume_profile: { d: 'M5 4 V20 M5 7 H15 M5 10 H19 M5 13 H12 M5 16 H17', dots: [[5, 13]] },
  price_range: { d: 'M6 4 H18 M6 20 H18 M12 4 V20 M9 7 L12 4 L15 7 M9 17 L12 20 L15 17' },
  date_range: { d: 'M4 6 V18 M20 6 V18 M4 12 H20 M7 9 L4 12 L7 15 M17 9 L20 12 L17 15' },
  date_price_range: { d: 'M4 4 H20 V20 H4 Z M12 6 V18 M6 12 H18 M10 8 L12 6 L14 8 M16 10 L18 12 L16 14' },

  // 5. BRUSHES, ARROWS & SHAPES
  brush: { d: 'M18 3 L21 6 L10 17 L6 18 L7 14 Z M4 20 C6 20 7 18 7 18' },
  highlighter: { d: 'M14 3 L21 10 L11 20 H4 V13 Z M3 20 H20' },
  arrow_marker: { d: 'M5 19 L19 5 M19 5 L11 6 L18 13 Z' },
  arrow: { d: 'M4 19 L19 5 M13 5 H19 V11', dots: [[4, 19], [19, 5]] },
  arrow_up: { d: 'M12 4 L5 12 H9 V20 H15 V12 H19 Z' },
  arrow_down: { d: 'M12 20 L5 12 H9 V4 H15 V12 H19 Z' },
  rectangle: { d: 'M4 6 H20 V18 H4 Z', dots: [[4, 6], [20, 6], [20, 18], [4, 18]] },
  rotated_rectangle: { d: 'M12 3 L21 12 L12 21 L3 12 Z', dots: [[12, 3], [21, 12], [12, 21], [3, 12]] },
  path: { d: 'M3 17 L8 8 L14 14 L20 6 M16 6 H20 V10', dots: [[3, 17], [8, 8], [14, 14]] },
  circle: { d: '', circles: [[12, 12, 8]], dots: [[12, 12], [20, 12]] },
  ellipse: { d: 'M3 12 A9 5.5 0 1 0 21 12 A9 5.5 0 1 0 3 12 Z', dots: [[3, 12], [21, 12], [12, 6.5], [12, 17.5]] },
  polyline: { d: 'M4 16 L8 6 L15 18 L20 9 L13 4', dots: [[4, 16], [8, 6], [15, 18], [20, 9]] },
  triangle: { d: 'M12 4 L20 19 H4 Z', dots: [[12, 4], [20, 19], [4, 19]] },
  arc: { d: 'M4 17 A10 10 0 0 1 20 17', dots: [[4, 17], [12, 8], [20, 17]] },
  curve: { d: 'M4 17 Q12 3 20 17', dots: [[4, 17], [12, 10], [20, 17]] },
  double_curve: { d: 'M3 16 C7 4 11 4 12 12 C13 20 17 20 21 8', dots: [[3, 16], [12, 12], [21, 8]] },

  // 6. TEXT, NOTES & CONTENT
  text: { d: 'M5 6 V4 H19 V6 M12 4 V20 M9 20 H15' },
  note: { d: 'M5 4 H19 V16 H5 Z M12 16 V21 M9 8 H15 M12 8 V13' },
  price_note: { d: 'M5 4 H19 V16 H5 Z M12 16 V21', label: { x: 12, y: 11.5, text: '$' } },
  pin: { d: 'M12 21 C12 21 18 14.5 18 10 A6 6 0 1 0 6 10 C6 14.5 12 21 12 21 Z', circles: [[12, 10, 2]] },
  table: { d: 'M3 5 H21 V19 H3 Z M3 10 H21 M3 14.5 H21 M9 5 V19 M15 5 V19' },
  callout: { d: 'M4 5 H20 V15 H11 L7 19 V15 H4 Z' },
  comment: { d: 'M5 6 H19 A2 2 0 0 1 21 8 V14 A2 2 0 0 1 19 16 H9 L5 19 V16 A2 2 0 0 1 3 14 V8 A2 2 0 0 1 5 6 Z' },
  price_label: { d: 'M4 6 H16 L20 11 L16 16 H4 Z M4 16 V20', dots: [[4, 20]] },
  signpost: { d: 'M12 14 V21 M12 6 L13.2 8.5 L16 8.9 L14 10.8 L14.5 13.5 L12 12.2 L9.5 13.5 L10 10.8 L8 8.9 L10.8 8.5 Z', circles: [[12, 9.5, 5.5]] },
  flag_mark: { d: 'M6 4 V21 M6 5 H18 L15 9 L18 13 H6' },
  image_marker: { d: 'M4 5 H20 V19 H4 Z M4 16 L9 11 L13 15 L16 12 L20 16', dots: [[8.5, 8.5]] },
  post_marker: { d: 'M5 4 L19 20 M19 4 L5 20' },
  idea_marker: { d: 'M9 18 H15 M10 21 H14 M9 15 C7 13.5 6.5 10.5 8 8.5 A5 5 0 0 1 16 8.5 C17.5 10.5 17 13.5 15 15 Z' },
};

export function getToolIcon(toolId: string): ToolIconSpec {
  return TOOL_ICONS[toolId] || DEFAULT_ICON;
}
