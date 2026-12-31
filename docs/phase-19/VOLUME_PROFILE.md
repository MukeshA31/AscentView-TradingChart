# Volume profile

Aggregate the reported execution levels across the selected last N bars. The panel requests up to 150 bars, reports partial coverage, and lists the 60 highest-volume levels. The endpoint returns the full bounded profile. Totals, bid and ask side volumes and net delta are computed from base quantities.

Lowest price wins a POC tie. Start at POC, compare the nearest remaining traded level on either side, and add the larger one. Equal volume selects the lower price. Empty price gaps contribute nothing. Stop as soon as the percentage target is met or exceeded, including the entire final level. The default is 70%. VAL and VAH are the lower edges of the included extreme buckets. Interior strict local peaks and troughs are HVN and LVN. Viewport, drawing-anchored ranges and separate named session controls remain open.
