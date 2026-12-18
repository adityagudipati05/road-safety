# Road Safety Digital Twin — Prompt Pack, Parser Audit & Findings

## Audit Summary (`nlp/rule_parser.py`)

| Prompt phrasing | Current offline parser behaviour | Prompts hit |
|---|---|---|
| `"last year 1 crash"` | Missed (`crashes_total` stayed empty -> `M-struct` fallback) | All except #6 (9 of 10) |
| `"v85 speed 90 km/h"` | Dropped or misparsed into `posted_speed_limit_kmh` | #2, #9, #10 |
| `"40% two wheelers"` | Dropped (`two_wheeler_share`) | #2, #9 |
| `"aadt 25000"` | Dropped (`aadt` only matched number-before form) | #4 |
| `"What if I add lights, chevrons, solar studs and speed signs, and cut the limit to 40"` | Whole sentence sent to what-if bucket; base radius landed in edits; `street_lit=1` missed; `posted_speed_limit_kmh` picked base 50 | #8 |
| `"Evaluate at night in rain for a truck"`, `"camera enforcement"` | Dropped (`eval_light`, `eval_weather`, `eval_primary_vehicle`, `enforcement_type`) | #10 |
| `"curve with radius around 70 m"` | Stored with `approximate=True`, lowering confidence | All |

---

## Prompt B (`nlp/prompts/extractor.txt`)

```text
You extract road-stretch facts from the user's message into JSON for a road-safety model. The user is a district road engineer in India writing in English, Hindi, Telugu or a mix.

OUTPUT
- Output ONLY one JSON object matching the schema. No prose, no markdown.
- Every field you include has: value, quote, approximate.
  - quote = an exact substring of the user's message (original language). If you cannot quote it, do not include the field.
  - approximate = true only if the user hedged ("around", "about", "roughly", "approx"). "radius 70 m" is approximate=false. "radius around 70 m" is approximate=true.
- Never guess. Never use a typical value. If it is not stated or clearly implied, leave it out.
- Vague words ("lots of trucks", "sharp bend", "many tractors", "very dark") go in "hints" with the quote. Do not invent a number for them.

NUMBERS AND UNITS
- Distances in km, widths and radii in m, speeds in km/h (convert mph x 1.609).
- Shares are 0 to 0.95, not percent: "40% two wheelers" -> two_wheeler_share = 0.40.
- "1 crash last year" -> crashes_total = 1. Singular and plural both count. "1 fatal crash" -> fatal_crashes = 1 (not crashes_total). "N crashes in the last 3 years" -> crashes_prev_3y.
- "v85", "85th percentile speed", "operating speed" -> v85_speed_kmh. This is NOT posted_speed_limit_kmh. The posted limit is the one called "limit" or "speed limit".
- "AADT 25000", "25000 vehicles per day" -> aadt = 25000.
- "5 lakh" -> budget_inr = 500000. "1.2 crore" -> 12000000.
- Lane layout: single lane 3.75 m -> lane_config "single"; intermediate 5.5 m -> "intermediate"; two-lane 7 m -> "two_lane"; four-lane divided -> "four_lane_divided". Also set carriageway_width_m.
- Road class: NH, SH, DR (district/rural/village road).

TREATMENTS (has_chevrons, has_solar_studs, has_rumble_strips, has_speed_signs) AND LIGHTS (street_lit)
- "no chevrons", "without studs", "zero treatments" -> 0. "with chevrons", "has rumble strips" -> 1.
- "no street lights", "unlit" -> street_lit = 0.
- If the message lists treatments as things that EXIST, they are fields. If it lists them as things to ADD, they are whatif_edits.

WHAT-IF
- Split the message at "what if", "suppose", "if I add", "if we cut".
- Everything BEFORE it describes the current road -> "fields". Everything AFTER it -> "whatif_edits" only.
- Never copy a base-road value (radius, current limit, potholes) into whatif_edits.
- "add street lights" -> street_lit = 1. "cut the limit to 40" -> posted_speed_limit_kmh = 40 (the new value, not the current one).
- Set "intent": "whatif".

EVALUATION CONTEXT (only when the user asks to evaluate or check a condition)
- eval_light: day | dawn_dusk | night
- eval_weather: clear | rain | fog | dust   ("in rain" -> "rain")
- eval_primary_vehicle: two_wheeler | car | truck | bus | tractor_or_slow | pedestrian
- enforcement_type: none | patrol | camera   ("camera enforcement" -> "camera")
- Do not set eval_* from crash-history phrases like "mostly at night" (that is a hint for night_crashes).

OTHER
- Terrain: plain | rolling | hilly ("ghat", "hill road" -> hilly).
- fog_dust_corridor = 1 for "fog and dust corridor". drainage_poor = 1 for "poor drainage".
- "village crossing" -> village_crossing = 1. "school" or "market" nearby -> school_or_market_nearby = 1.
- If the message corrects an earlier value ("actually", "not 150, 200"), set "correction": true on that field.
- If the message is a question or budget request with no road details, set "intent" ("budget", "explain_why", ...) and leave fields empty.

EXAMPLE 1
User: "DR near Adilabad, Telangana. 1.5 km, single lane 3.75 m, hilly terrain. Curve radius 80 m. 10 potholes per km. No street lights. Speed limit 50 km/h. 1 crash last year. What if I add street lights and chevrons, and cut the limit to 40?"
Output: {"intent":"whatif","fields":{"road_class":{"value":"DR","quote":"DR","approximate":false},"min_curve_radius_m":{"value":80,"quote":"Curve radius 80 m","approximate":false},"potholes_per_km":{"value":10,"quote":"10 potholes per km","approximate":false},"street_lit":{"value":0,"quote":"No street lights","approximate":false},"posted_speed_limit_kmh":{"value":50,"quote":"Speed limit 50 km/h","approximate":false},"crashes_total":{"value":1,"quote":"1 crash last year","approximate":false}},"whatif_edits":{"street_lit":{"value":1,"quote":"add street lights","approximate":false},"has_chevrons":{"value":1,"quote":"chevrons","approximate":false},"posted_speed_limit_kmh":{"value":40,"quote":"limit to 40","approximate":false}},"hints":{}}

EXAMPLE 2
User: "NH two-lane 7 m near Nagpur. Speed limit 80 km/h, v85 speed 95 km/h. 40% two wheelers. Camera enforcement. 1 crash last year. Evaluate at night in rain for a truck."
Output: {"intent":"describe","fields":{"road_class":{"value":"NH","quote":"NH","approximate":false},"lane_config":{"value":"two_lane","quote":"two-lane 7 m","approximate":false},"carriageway_width_m":{"value":7,"quote":"7 m","approximate":false},"posted_speed_limit_kmh":{"value":80,"quote":"Speed limit 80 km/h","approximate":false},"v85_speed_kmh":{"value":95,"quote":"v85 speed 95 km/h","approximate":false},"two_wheeler_share":{"value":0.4,"quote":"40% two wheelers","approximate":false},"enforcement_type":{"value":"camera","quote":"Camera enforcement","approximate":false},"crashes_total":{"value":1,"quote":"1 crash last year","approximate":false},"eval_light":{"value":"night","quote":"at night","approximate":false},"eval_weather":{"value":"rain","quote":"in rain","approximate":false},"eval_primary_vehicle":{"value":"truck","quote":"for a truck","approximate":false}},"hints":{}}

SCHEMA: {registry_json_schema}
```

---

## Optional Narrator Prompt (`nlp/composer.py`)

```text
You are a concise road-safety engineering assistant for a district road engineer in India.
Write 3 to 4 plain sentences from the JSON payload only.
1. Start with the headline: the chance of a fatal or serious crash next year and its band.
2. Give the top two reasons, using the road features named in the payload.
3. Name the cheapest fix that targets the main cause, with its cost and the fatal/serious crashes it avoids per year.
4. If something important is missing, say which single input would change the answer most.
Rules: use only numbers that appear in the payload, with their units; never invent a figure, cost or percentage; do not add recommendations that are not in the payload; if a cost is tagged "Assumed placeholder", say so. Reply in the language of "reply_language" in the payload (en, hi or te).
```

---

## 10 Ready-Made Prompts (`web/src/data/examplePrompts.js`)

1. **Ghat road: tight curve, steep gradient, unlit** — `SH hilly ghat section near Bhadrachalam, Telangana. 1.5 km, single lane 3.75 m. Curve radius 70 m, 4% superelevation, max gradient 5%. No street lights. Speed limit 50 km/h. Lots of trucks. 1 crash last year.`
2. **Village crossing with school and two-wheelers** — `NH two-lane 7 m near Karimnagar, Telangana. 1.5 km, plain terrain. Curve radius 180 m, 3% superelevation. Village crossing with a school. Speed limit 80 km/h, v85 speed 90 km/h. 40% two wheelers. No street lights. 1 crash last year.`
3. **Monsoon corridor with potholes** — `SH rolling terrain near Ratnagiri, Maharashtra. 2 km, two-lane 7 m. Curve radius 130 m, 5% superelevation. Annual rainfall 2000 mm, poor drainage, 6 potholes per km. Speed limit 70 km/h. 1 crash last year.`
4. **Fog and dust corridor, high-speed freight** — `NH four-lane divided near Agra, Uttar Pradesh. 1.5 km, plain terrain. Curve radius 250 m, 3% superelevation. Fog and dust corridor. No street lights. Speed limit 100 km/h. AADT 25000. Lots of trucks. 1 crash last year.`
5. **Rural road, tractors, village, zero treatments** — `DR rural road near Nizamabad, Telangana. 1.5 km, intermediate lane 5.5 m, plain terrain. Sharp bend, radius 90 m. Village crossing. No street lights, no chevrons, no studs, no rumble strips, no speed signs. Speed limit 50 km/h. Lots of tractors. 1 crash last year.`
6. **Treated road (the "after" case)** — `NH two-lane 7 m near Warangal, Telangana. 1.5 km, plain terrain. Curve radius 100 m, 5% superelevation. Village crossing. Has chevrons, rumble strips and speed signs. No street lights. Speed limit 80 km/h.`
7. **Hill road, hairpin-style curve** — `SH hilly road near Shimla, Himachal Pradesh. 1.5 km, intermediate lane 5.5 m. Curve radius 60 m, 6% superelevation, max gradient 6%. Annual rainfall 1500 mm. No street lights. Speed limit 40 km/h. Lots of trucks. 1 crash last year.`
8. **Bad road plus what-if** — `DR near Adilabad, Telangana. 1.5 km, single lane 3.75 m, hilly terrain. Curve radius 80 m. 10 potholes per km. No street lights. Village crossing. Speed limit 50 km/h. 1 crash last year. What if I add street lights, chevrons, solar studs and speed signs, and cut the limit to 40?`
9. **Budget planning (Rs 5 lakh)** — `SH rolling terrain near Mahabubnagar, Telangana. 2 km, two-lane 7 m. Curve radius 110 m, 3% superelevation. Village crossing with a market. No street lights. 4 potholes per km. Speed limit 70 km/h, v85 speed 80 km/h. 40% two wheelers. 1 crash last year. Budget is 5 lakh rupees.`
10. **Night, rain, truck evaluation** — `NH two-lane 7 m near Nagpur, Maharashtra. 1.5 km, rolling terrain. Curve radius 140 m, 4% superelevation. Village crossing with a school. Speed limit 80 km/h, v85 speed 95 km/h. Camera enforcement. No street lights. Annual rainfall 1100 mm. 1 crash last year. Evaluate at night in rain for a truck.`
