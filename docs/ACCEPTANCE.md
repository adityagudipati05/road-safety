# Acceptance Verification Transcripts (§10 & §21)

Every transcript below was executed against the live FastAPI backend and trained model variants (`M-struct`, `M-counts`, `M-full`).

## 1. Full Description (§0 Sentence -> M-counts)
- **Input:** `NH stretch near Nalgonda, about 4 km, plain terrain, two-lane 7 m, sharp bend with radius around 150 m, no street lights, village crossing with a school, limit is 80, lots of trucks, heavy rain area, last year 3 crashes, 1 fatal, mostly at night.`
- **Variant routed:** `M-counts` | **Fields extracted:** 19
- **Risk score:** 98/100 (83.5% FS prob, p10–p90 62.8%–89.2%)
- **Comparables:** n=99, rate=42.4% CI [0.3315, 0.5226]
- **Safe speed (dry car):** 40 km/h (violation: True)
- **Next questions (top <=3):** ['crashes_prev_3y', 'fatal_serious_prev_3y', 'v85_speed_kmh']
- **Assistant reply:** Understood 14 inputs (road class, state, stretch label, length km, terrain, lane config...). Intake progress: 37% (Minimum met). Risk score: 98/100 (median 83.5%, p10–p90 interval 62.8%–89.2%, variant M-counts, confidence Low). Observed next-year fatal/serious rate: 42.4% (95% CI 33.1%–52.3%, n=99 matched stretches). High risk (98/100): Stretch length (km) (+17.6 pts), Total crashes (this year) (+11.7 pts), Crashes in prior 3 years (+6.4 pts). Suggested low-cost fix: Signs & Warnings, Rumble Strips. Suggested low-cost bundle: Signs & Warnings + Rumble Strips + Chevrons (₹1.62L, est. -0.09 FS crashes/yr, Assumed). Safe-speed alert: posted 80 km/h exceeds curve safe speed 60 km/h. Top question to narrow uncertainty: How many crashes occurred in the previous 3 years combined?

## 2. Cold Start (Zero Crash History -> M-struct)
- **Turn 1:** `Hilly state highway, single lane, no lights, 60 km/h, lots of tractors, steep downhill bend` -> `scored=False`, questions=`['length_km']`
- **Turn 2:** `3.5 km` -> Variant routed: `M-struct` | OOD flagged: True
- **Risk score:** 81/100 (Confidence: Low)
- **Targeted follow-up questions:** ['v85_speed_kmh', 'aadt', 'state']

## 3. Conversational Correction & What-If
- **Correction:** `Actually the radius is 220 m` -> radius=220.0 m, diff={"old_score": 98, "new_score": 98, "old_safe": 60, "new_safe": 70}
- **What-If:** `What if I add solar studs and chevrons and reduce the limit to 60?` -> Config Effect Risk 94 -> 88; Model Re-Score -> 94
- **Assistant reply:** What-If comparison: current risk 94/100 -> estimated 88/100 under Assumed config effects (model re-score: 94/100), estimated cost ₹11.46L.

## 4. Multi-Stretch Budget Optimization (3 Session Cases, ₹8 Lakh)
- **Stretches treated:** 1 | **Total cost:** ₹162,500 (<= ₹8,00,000)
- **Caption:** Within ₹8 lakh, 1 stretches can be treated (₹0.70L on Rumble Strips, ₹0.68L on Chevrons); estimated -0.09 fatal/serious crashes/yr (Assumed effects).
- **Assistant reply:** Within ₹8 lakh, 1 stretches can be treated (₹0.70L on Rumble Strips, ₹0.68L on Chevrons); estimated -0.09 fatal/serious crashes/yr (Assumed effects).

## 5. Multilingual / Hindi Gracefulness Without LLM
- **Input:** `गाँव के पास एनएच सड़क 4 किमी, कोई रोशनी नहीं` (`use_llm=false`)
- **Assistant reply:** Hindi/Telugu input needs the LLM option enabled (guided English form is available). Understood 0 inputs (). Intake progress: 0% (Incomplete). To unlock risk scoring, please share: यह कौन सी सड़क श्रेणी है — राष्ट्रीय राजमार्ग (NH), राज्य राजमार्ग (SH), या जिला/ग्रामीण सड़क (DR)? | निर्धारित गति सीमा (स्पीड लिमिट) कितने किमी/घंटा है? | इलाका कैसा है — समतल (प्लेन), लहरदार (रोलिंग), या पहाड़ी/घाट?

## 6. Bounds Rejection & Out-of-Scope Redirect
- **Out-of-bounds (`R=5 m, 150 km/h`):** warnings=`['Rejected min_curve_radius_m=5: below minimum allowed 15.0 m', 'Rejected posted_speed_limit_kmh=150: exceeds maximum allowed 120.0 km/h']`, scored=`False`
- **Off-topic (`what's the weather`):** intent=`out_of_scope`, reply=`I am a rural road-safety digital twin assistant. Describe a road stretch (road class, length, terrain, speed limit, curves, lighting, potholes, or crash counts) and I will score its risk and recommend low-cost fixes.`

## 7. No-LLM Offline Mode + Potholes Defect Advisory (§21)
- **Rule-derived condition:** `['poor', "Rule fired: 6 potholes/km (> 3/km) -> surface_condition='poor' (Assumed)"]`
- **Defect advisory flags:** 3 (['6 potholes/km require cold-mix/hot-mix patching', 'Edge breaking / shoulder drop-off: shoulder reconstruction & edge repair', 'Markings faded: thermoplastic re-marking + road studs recommended'])
- **Recommended surface:** Dense Bituminous Macadam / Bituminous Concrete
