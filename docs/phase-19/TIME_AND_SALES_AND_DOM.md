# Time and sales, depth and liquidity

Market detail offers a filtered window of the 40 most recent matching aggregates from the bounded trade response. Base quantities and UTC times are venue-specific. USDT notional is rounded for display. Pausing freezes this panel while ingestion continues.

Depth follows [Binance local book synchronization](https://github.com/binance/binance-spot-api-docs/blob/master/web-socket-streams.md#how-to-manage-a-local-order-book-correctly). Buffer diffs before requesting a 1,000-level snapshot, skip already covered events and require each new interval to cover the next ID. Apply absolute quantities, remove zeroes and resnapshot on gaps, overflow or crossing. Report the top 20 per side, cumulative sizes, spread, mid and normalized bid minus ask depth. This is resting liquidity.

The heatmap stores a maximum of 60 observed frames per active symbol in process. Its horizontal axis is local receipt time and its price axis spans observed top levels. Color encodes side and relative size. Disconnections are shown as recent resets. History is lost on expiry or restart. There is no reconstructed pre-subscription book. A depth snapshot cannot guarantee completeness far beyond its original price boundaries.
