export interface ToolPaletteItem {
  id: string;
  label: string;
  hotkey?: string;
  section: string;
}

export interface ToolGroupDefinition {
  id: string;
  label: string;
  defaultTool: string;
  items: ToolPaletteItem[];
}

export const LEFT_DOCK_GROUPS: ToolGroupDefinition[] = [
  {
    id: 'lines',
    label: 'Lines, Channels & Pitchforks',
    defaultTool: 'trendline',
    items: [
      { id: 'trendline', label: 'Trendline', hotkey: 'Alt+T', section: 'LINES' },
      { id: 'ray', label: 'Ray', section: 'LINES' },
      { id: 'info_line', label: 'Info line', section: 'LINES' },
      { id: 'extended_line', label: 'Extended line', section: 'LINES' },
      { id: 'trend_angle', label: 'Trend angle', section: 'LINES' },
      { id: 'horizontal', label: 'Horizontal line', hotkey: 'Alt+H', section: 'LINES' },
      { id: 'horizontal_ray', label: 'Horizontal ray', hotkey: 'Alt+J', section: 'LINES' },
      { id: 'vertical', label: 'Vertical line', hotkey: 'Alt+V', section: 'LINES' },
      { id: 'crossline', label: 'Crossline', hotkey: 'Alt+C', section: 'LINES' },
      { id: 'parallel_channel', label: 'Parallel channel', section: 'CHANNELS' },
      { id: 'regression_trend', label: 'Regression trend', section: 'CHANNELS' },
      { id: 'flat_channel', label: 'Flat top/bottom', section: 'CHANNELS' },
      { id: 'disjoint_channel', label: 'Disjoint channel', section: 'CHANNELS' },
      { id: 'pitchfork', label: 'Pitchfork', section: 'PITCHFORKS' },
      { id: 'schiff_pitchfork', label: 'Schiff pitchfork', section: 'PITCHFORKS' },
      { id: 'modified_schiff_pitchfork', label: 'Modified Schiff pitchfork', section: 'PITCHFORKS' },
    ],
  },
  {
    id: 'fib_gann',
    label: 'Fibonacci & Gann',
    defaultTool: 'fib_retracement',
    items: [
      { id: 'fib_retracement', label: 'Fib retracement', hotkey: 'Alt+F', section: 'FIBONACCI' },
      { id: 'fib_extension', label: 'Trend-based fib extension', section: 'FIBONACCI' },
      { id: 'fib_channel', label: 'Fib channel', section: 'FIBONACCI' },
      { id: 'fib_time_zone', label: 'Fib time zone', section: 'FIBONACCI' },
      { id: 'fib_fan', label: 'Fib speed resistance fan', section: 'FIBONACCI' },
      { id: 'fib_trend_time', label: 'Trend-based fib time', section: 'FIBONACCI' },
      { id: 'fib_circles', label: 'Fib circles', section: 'FIBONACCI' },
      { id: 'fib_spiral', label: 'Fib spiral', section: 'FIBONACCI' },
      { id: 'fib_arcs', label: 'Fib speed resistance arcs', section: 'FIBONACCI' },
      { id: 'fib_wedge', label: 'Fib wedge', section: 'FIBONACCI' },
      { id: 'pitchfan', label: 'Pitchfan', section: 'FIBONACCI' },
      { id: 'gann_box', label: 'Gann box', section: 'GANN' },
      { id: 'gann_square_fixed', label: 'Gann square fixed', section: 'GANN' },
      { id: 'gann_square', label: 'Gann square', section: 'GANN' },
      { id: 'gann_fan', label: 'Gann fan', section: 'GANN' },
    ],
  },
  {
    id: 'patterns',
    label: 'Patterns, Elliott Waves & Cycles',
    defaultTool: 'xabcd_pattern',
    items: [
      { id: 'xabcd_pattern', label: 'XABCD pattern', section: 'CHART PATTERNS' },
      { id: 'cypher_pattern', label: 'Cypher pattern', section: 'CHART PATTERNS' },
      { id: 'head_and_shoulders', label: 'Head and shoulders', section: 'CHART PATTERNS' },
      { id: 'abcd_pattern', label: 'ABCD pattern', section: 'CHART PATTERNS' },
      { id: 'triangle_pattern', label: 'Triangle pattern', section: 'CHART PATTERNS' },
      { id: 'three_drives', label: 'Three drives pattern', section: 'CHART PATTERNS' },
      { id: 'elliott_impulse', label: 'Elliott impulse wave (1·2·3·4·5)', section: 'ELLIOTT WAVES' },
      { id: 'elliott_correction', label: 'Elliott correction wave (A·B·C)', section: 'ELLIOTT WAVES' },
      { id: 'elliott_triangle', label: 'Elliott triangle wave (A·B·C·D·E)', section: 'ELLIOTT WAVES' },
      { id: 'elliott_double_combo', label: 'Elliott double combo wave (W·X·Y)', section: 'ELLIOTT WAVES' },
      { id: 'elliott_triple_combo', label: 'Elliott triple combo wave (W·X·Y·X·Z)', section: 'ELLIOTT WAVES' },
      { id: 'cyclic_lines', label: 'Cyclic lines', section: 'CYCLES' },
      { id: 'time_cycles', label: 'Time cycles', section: 'CYCLES' },
      { id: 'sine_line', label: 'Sine line', section: 'CYCLES' },
    ],
  },
  {
    id: 'forecast',
    label: 'Forecasting, Volume & Measurers',
    defaultTool: 'long_position',
    items: [
      { id: 'long_position', label: 'Long position', section: 'FORECASTING' },
      { id: 'short_position', label: 'Short position', section: 'FORECASTING' },
      { id: 'position_forecast', label: 'Position forecast', section: 'FORECASTING' },
      { id: 'bars_pattern', label: 'Bars pattern', section: 'FORECASTING' },
      { id: 'ghost_feed', label: 'Ghost feed', section: 'FORECASTING' },
      { id: 'sector', label: 'Sector', section: 'FORECASTING' },
      { id: 'anchored_vwap', label: 'Anchored VWAP', section: 'VOLUME-BASED' },
      { id: 'fixed_volume_profile', label: 'Fixed range volume profile', section: 'VOLUME-BASED' },
      { id: 'anchored_volume_profile', label: 'Anchored volume profile', section: 'VOLUME-BASED' },
      { id: 'price_range', label: 'Price range', section: 'MEASURERS' },
      { id: 'date_range', label: 'Date range', section: 'MEASURERS' },
      { id: 'date_price_range', label: 'Date and price range', section: 'MEASURERS' },
    ],
  },
  {
    id: 'shapes',
    label: 'Brushes, Arrows & Shapes',
    defaultTool: 'rectangle',
    items: [
      { id: 'brush', label: 'Brush', section: 'BRUSHES' },
      { id: 'highlighter', label: 'Highlighter', section: 'BRUSHES' },
      { id: 'arrow_marker', label: 'Arrow marker', section: 'ARROWS' },
      { id: 'arrow', label: 'Arrow', section: 'ARROWS' },
      { id: 'arrow_up', label: 'Arrow mark up', section: 'ARROWS' },
      { id: 'arrow_down', label: 'Arrow mark down', section: 'ARROWS' },
      { id: 'rectangle', label: 'Rectangle', hotkey: 'Alt+Shift+R', section: 'SHAPES' },
      { id: 'rotated_rectangle', label: 'Rotated rectangle', section: 'SHAPES' },
      { id: 'path', label: 'Path', section: 'SHAPES' },
      { id: 'circle', label: 'Circle', section: 'SHAPES' },
      { id: 'ellipse', label: 'Ellipse', section: 'SHAPES' },
      { id: 'polyline', label: 'Polyline', section: 'SHAPES' },
      { id: 'triangle', label: 'Triangle', section: 'SHAPES' },
      { id: 'arc', label: 'Arc', section: 'SHAPES' },
      { id: 'curve', label: 'Curve', section: 'SHAPES' },
      { id: 'double_curve', label: 'Double curve', section: 'SHAPES' },
    ],
  },
  {
    id: 'text',
    label: 'Text, Notes & Content',
    defaultTool: 'text',
    items: [
      { id: 'text', label: 'Text', section: 'TEXT AND NOTES' },
      { id: 'note', label: 'Note', section: 'TEXT AND NOTES' },
      { id: 'price_note', label: 'Price note', section: 'TEXT AND NOTES' },
      { id: 'pin', label: 'Pin', section: 'TEXT AND NOTES' },
      { id: 'table', label: 'Table', section: 'TEXT AND NOTES' },
      { id: 'callout', label: 'Callout', section: 'TEXT AND NOTES' },
      { id: 'comment', label: 'Comment', section: 'TEXT AND NOTES' },
      { id: 'price_label', label: 'Price label', section: 'TEXT AND NOTES' },
      { id: 'signpost', label: 'Signpost', section: 'TEXT AND NOTES' },
      { id: 'flag_mark', label: 'Flag mark', section: 'TEXT AND NOTES' },
      { id: 'image_marker', label: 'Image', section: 'CONTENT' },
      { id: 'post_marker', label: 'Post', section: 'CONTENT' },
      { id: 'idea_marker', label: 'Idea', section: 'CONTENT' },
    ],
  },
];

export const STAMP_GLYPHS: string[] = [
  '★', '▲', '▼', '●', '◆', '■', '⚑', '⚡',
  '✓', '✕', '!', '?', '↗', '↘', '→', '←',
  '↑', '↓', '⌖', '◎', '◉', '◈', '✦', '✧',
  '☀', '☾', '♥', '♠', '♣', '♦', '⊕', '⊗',
];
