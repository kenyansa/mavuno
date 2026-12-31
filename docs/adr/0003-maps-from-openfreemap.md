# 3. Maps come from OpenFreeMap

**Decision.** The map uses MapLibre GL with OpenStreetMap data, served by [OpenFreeMap](https://openfreemap.org/tos/).

**Why.** It needs no account, key or payment, and its terms (read on 31 December 2026) allow commercial use. The credit to OpenStreetMap and OpenMapTiles is required, and is always visible on the map.

**Cost.**

- There is no guarantee that it stays up. The map is therefore never the only way: a farmer can use the phone's location, or save without a pin.
- OpenFreeMap sees which area a person looks at, though not who they are or where they put the pin. The page policy allows the browser to talk to that one address only.
- The library is large, so it is loaded only when someone opens the map.

If it becomes too slow or closes, the style address in `farm-map.tsx` and the policy in `Caddyfile` are all that change. OpenFreeMap can also be run on our own server.
