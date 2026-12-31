# Measurement log

December 30, 2026, Windows development workstation, Node 22.16.0. scripts/verify-spot.cjs timed one in-process single-tick one-minute aggregation per tape. Network and rendering are excluded.

| Symbol | Aggregates in tape | Elapsed ms |
|---|---:|---:|
| BTCUSDT | 2,001 | 16.42 |
| ETHUSDT | 1,004 | 9.60 |
| SOLUSDT | 1,002 | 6.84 |
| BNBUSDT | 1,000 | 8.15 |

The 06:14 UTC closed minute had 652 aggregates across four pairs, roughly 10.9 aggregates/s combined. A constant rate would mean about 939,000 records/day. At an illustrative 400 bytes per record and 120 bytes across indexes that is about 488 MB/day before WAL and bloat. Actual row and index sizes require measurement. Four 20,000-record tapes at that payload assumption would hold about 32 MB before JS object overhead, queues and bars. These are sizing examples only.

The isolated Docker storage test took 126.99 ms for its first 1,000-row transaction including cleanup. No sustained throughput, p95, FPS, CPU, concurrency or memory guarantee follows from these samples. The two-second chart polling interval exceeds a 250 ms delivery budget. Profile actual traffic before increasing quotas or enabling external clients.
