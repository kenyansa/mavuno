# 1. Places use the electoral commission's codes and one centre point

**Decision.** Counties, constituencies and wards use the official IEBC codes as primary keys. Each ward stores one centre point, not its boundary. Names and points come from two open data sets, kept as CSV files and loaded after every migration.

**Why.** The codes are public, stable, and shared with other Kenyan data. Search only needs a distance, and the boundaries are 33 MB against 51 KB for the points. Files that load again safely make a corrected name a one-line change.

**Cost.** We cannot tell which ward a farm pin is in. If that is needed, add boundaries then. If wards are redrawn, the codes may change, and that needs a real migration.
