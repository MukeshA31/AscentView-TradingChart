# Order flow architecture

The new execution path lives in the existing server orderflow module. One process shares one TradeStore per requested symbol. Chart polling renews a 60-second lease. Each store owns a TradeFeed, a bounded execution tape, a write queue and an aggregation cache. Separate depth subscriptions have a 45-second idle deadline. There is no upstream subscription per browser.

The Angular chart toolbar selects Bid × Ask, Delta or Volume. The chart container detaches the quote stream, uses executed OHLC and passes the same coordinates to ChartRenderer, crosshair and drawings. Large cells display quantities, medium cells fall back to signed delta in Bid × Ask and narrow cells use color. The controls store settings under the current profile, layout and pane. Existing workspace persistence saves the chart type. The controls report unavailable feeds, gaps and CVD start. The latest bar may still change. Ordinary quote overlays are suppressed during execution display.

The distribution switch defaults off. Use [the verification guide](PHASE_19_TEST_RESULTS.md) for isolated tests. The existing scanner, legacy model features and broker controls remain independent. Read [the audit](PHASE_19_ARCHITECTURE_AUDIT.md) and [completion report](PHASE_19_COMPLETION_REPORT.md) before release.
