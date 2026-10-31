# Synthetic EDR training variants

This folder contains eight deterministic synthetic variants (variant 03 through 10) for each of the 14 original `SIMULATED_*.csv` scenario traces.

- 112 generated traces, 37,200 telemetry rows total.
- Columns and scenario event markers are retained from the matching source CSV.
- Generation applies small, temporally correlated sensor drift and bounded changes to speed, handling, GPS path, and vehicle condition.
- These are simulated descendants of 14 source cases, not new independent incidents or real-world observations. They are used to add modest variation to the browser's CSV nearest-case classifier; the classifier groups descendants by their shared source case so they do not count as independent votes.
- Regenerate with `python3 scripts/generate_synthetic_scenarios.py` from the project root.
