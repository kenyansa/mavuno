# 4. Search measures from ward to ward

**Decision.** Until a deposit is paid, every distance is between the centres of two wards: the farm's and the buyer's. The limit of each product, the ranking and the grouping of farms all use it. The farm's pin is never used, not even inside a query.

**Why.** Showing a rounded distance is not enough to hide a pin. If the pin decided who is within 300 km, or who comes first, someone could search from many wards, note where a farm appears, disappears or changes place, and work out where it is.

**How it is kept.** Search, the page of a listing and the harvest map read one database view, `searchable_listings`, which has no pin. A test moves a pin to the other side of the country and checks that nothing a buyer gets has changed.

**Cost.** A distance can be wrong by several km, and by more in the large wards of the north. Against limits of 300 km and more, that matters little. After the deposit, the buyer gets the real place.

The view reads the tables of several modules, which the code of a module may not do. It is the one agreed exception: the rules for what buyers may see are then written once.
