#!/usr/bin/env python3
"""
Synthetic rural-road crash dataset, India-style (km/h, NH/SH/district roads).

Outputs
  stretch_year_dataset.csv : one row per stretch per year (2016-2024), label = fatal/serious crash next year
  crash_records.csv        : one row per simulated crash (2013-2025), for hour/day/condition charts

All values are SIMULATED. Patterns follow broad real-world relationships; the numbers are
assumptions, not measurements. Do not present results from this data as real-world findings.
Run:  python generate_dataset.py
"""
import numpy as np, pandas as pd

SEED, N, OUT = 2026, 9000, "."
Y0, Y1, EXP0, EXP1 = 2013, 2025, 2016, 2024    # simulated years / exported stretch-year rows
rng = np.random.default_rng(SEED)
years = np.arange(Y0, Y1 + 1); NY = len(years); t = years - 2016
sig = lambda z: 1 / (1 + np.exp(-z))

# state, weight, approx annual rain mm, P(plain), P(rolling), P(hilly), fog/dust tendency
ST = [("Telangana",.07,900,.75,.20,.05,.04),("Andhra Pradesh",.07,950,.70,.25,.05,.04),
      ("Tamil Nadu",.08,950,.70,.25,.05,.03),("Karnataka",.08,1150,.55,.30,.15,.04),
      ("Maharashtra",.10,1100,.55,.30,.15,.04),("Madhya Pradesh",.08,1000,.60,.30,.10,.08),
      ("Uttar Pradesh",.12,950,.90,.10,.00,.20),("Rajasthan",.08,500,.80,.15,.05,.12),
      ("Gujarat",.06,800,.80,.15,.05,.05),("Odisha",.05,1450,.60,.30,.10,.05),
      ("Bihar",.06,1200,.95,.05,.00,.20),("West Bengal",.05,1750,.85,.10,.05,.12),
      ("Himachal Pradesh",.03,1250,.05,.25,.70,.08),("Uttarakhand",.03,1550,.05,.25,.70,.10)]
names = [s[0] for s in ST]; sw = np.array([s[1] for s in ST]); sw /= sw.sum()
srain = np.array([s[2] for s in ST], float); sfog = np.array([s[6] for s in ST])
si = rng.choice(len(ST), N, p=sw); state = np.array(names)[si]
tp = np.array([s[3:6] for s in ST])[si]; uu = rng.random(N)
terr = np.where(uu < tp[:, 0], "plain", np.where(uu < tp[:, 0] + tp[:, 1], "rolling", "hilly"))
hilly, rolling = terr == "hilly", terr == "rolling"

rc = rng.choice(["NH", "SH", "DR"], N, p=[.30, .30, .40])
CFG = ["single", "intermediate", "two_lane", "four_lane_divided"]
CP = {"NH": [0, .05, .55, .40], "SH": [.05, .40, .52, .03], "DR": [.35, .50, .15, 0]}
cfg = np.empty(N, object)
for c in CP:
    m = rc == c; cfg[m] = rng.choice(CFG, m.sum(), p=CP[c])
cfg[(cfg == "four_lane_divided") & hilly] = "two_lane"
width = pd.Series(cfg).map({"single": 3.75, "intermediate": 5.5, "two_lane": 7.0, "four_lane_divided": 14.0}).values
length = np.round(np.clip(rng.lognormal(0, .45, N), .5, 3.0), 1)

village = rng.random(N) < np.select([rc == "NH", rc == "SH"], [.30, .40], .45)
school = village & (rng.random(N) < .55)
lit = np.where(village, rng.random(N) < .35, rng.random(N) < .03)

limit = np.select([rc == "NH", rc == "SH"], [80, 70], 50).astype(float)
limit[(rc == "NH") & (cfg == "four_lane_divided") & (rng.random(N) < .6)] = 100
limit[hilly] = np.select([rc[hilly] == "NH", rc[hilly] == "SH"], [rng.choice([50, 60], hilly.sum()), 50], 40)
vm = village & (rng.random(N) < .5); limit[vm] = np.minimum(limit[vm], 50)

aadt0 = np.clip(np.select([rc == "NH", rc == "SH"], [9000, 4000], 1200) *
                pd.Series(cfg).map({"single": .4, "intermediate": .6, "two_lane": 1, "four_lane_divided": 2.2}).values *
                rng.lognormal(0, .45, N), 150, 60000)
bm = lambda mean, conc, n: rng.beta(mean * conc, (1 - mean) * conc, n)
heavy = bm(np.select([rc == "NH", rc == "SH"], [.28, .18], .10), 20, N)
twov = bm(np.select([rc == "NH", rc == "SH"], [.30, .38], .50), 25, N)
slow = bm(np.select([rc == "NH", rc == "SH"], [.03, .06], .10), 30, N)
tot = heavy + twov + slow; k = np.where(tot > .95, .95 / tot, 1)
heavy, twov, slow = heavy * k, twov * k, slow * k

curve = rng.random(N) < np.select([hilly, rolling], [.70, .35], .18)
R = np.where(curve, np.clip(rng.lognormal(np.where(hilly, np.log(110), np.log(230)), .5), 30, 495),
             np.clip(rng.lognormal(7.3, .5), 520, 6000))
e_des = np.clip((limit ** 2 / (127 * R) - .15) * 100, 2.5, np.where(hilly, 10, 7))
e_act = np.where(curve & (rng.random(N) < .35), np.maximum(e_des - rng.uniform(.5, 3, N), 2.0), e_des)
safe_dry = np.clip(np.sqrt(127 * R * (e_act / 100 + .15)), 20, 120)
grad = np.where(hilly, np.clip(4 + abs(rng.normal(0, 1.5, N)), 0, 9),
                np.where(rolling, np.clip(2 + abs(rng.normal(0, 1.2, N)), 0, 5), np.clip(abs(rng.normal(0, .8, N)), 0, 3)))
crest = rng.random(N) < np.select([hilly, rolling], [.20, .12], .03)
jct = rng.poisson(np.select([rc == "NH", rc == "SH"], [.7, .9], .6) * length)

sh = np.empty(N)
for c, vals, p in [("NH", [0, 1, 1.5, 2.5], [.10, .25, .35, .30]), ("SH", [0, .5, 1, 1.5], [.25, .35, .30, .10]),
                   ("DR", [0, .5, 1], [.55, .30, .15])]:
    m = rc == c; sh[m] = rng.choice(vals, m.sum(), p=p)
sh[hilly] = np.minimum(sh[hilly], .5); sh[cfg == "four_lane_divided"] = np.maximum(sh[cfg == "four_lane_divided"], 1.5)
sh_paved = (sh >= 1.5) | ((sh > 0) & (rng.random(N) < .4))

surf = np.empty(N, object)
for c, vals, p in [("NH", ["bitumen", "concrete"], [.89, .11]), ("SH", ["bitumen", "concrete"], [.97, .03]),
                   ("DR", ["bitumen", "gravel_wbm", "paver_block", "concrete"], [.83, .08, .02, .07])]:
    m = rc == c; surf[m] = rng.choice(vals, m.sum(), p=p)
surf[curve & (rc != "DR") & (surf == "bitumen") & (rng.random(N) < .05)] = "bitumen_hfst"
age0 = rng.integers(0, 11, N)
rain0 = srain[si] * rng.lognormal(0, .15, N)
drain_poor = rng.random(N) < np.clip(.06 + rain0 / 12000 + .04 * (terr == "plain"), 0, .3)
fogc = rng.random(N) < (.05 + sfog[si] * .6)
v85 = np.round(np.clip(limit * np.clip(rng.normal(1.03, .13, N), .7, 1.45) * np.where(hilly, .9, 1), 20, 130))
v85 = np.where(curve, np.minimum(v85, safe_dry * rng.uniform(1.0, 1.4, N)), v85)

u = rng.gamma(1.8, 1 / 1.8, N)                                   # persistent stretch-level hazard
prog = rng.random(N) < np.select([rc == "NH", rc == "SH"], [.50, .28], .08) * np.clip(u ** .5, .5, 2)
iy = rng.integers(2015, 2024, N)
yr_chev = np.where(prog & curve & (rng.random(N) < .9), iy, 9999)
yr_stud = np.where(prog & (rng.random(N) < .7), iy + rng.integers(0, 3, N), 9999)
yr_rumb = np.where(prog & (curve | (jct >= 1) | village) & (rng.random(N) < .6), iy + rng.integers(0, 3, N), 9999)
yr_sign = np.where(prog & (rng.random(N) < .85), iy, 9999)
Y = years[None, :]
chev, stud, rumb, sign = [(a[:, None] <= Y) for a in (yr_chev, yr_stud, yr_rumb, yr_sign)]

# ---- time-varying ----
climate = rng.lognormal(0, .18, (len(ST), NY))
rain_y = rain0[:, None] * climate[si]
covid_t = np.where(years == 2020, .72, np.where(years == 2021, .90, 1.0))[None, :]
aadt_y = aadt0[:, None] * 1.04 ** t[None, :] * covid_t * rng.lognormal(0, .08, (N, NY))
age_y = (age0[:, None] + t[None, :]) % 11
score = age_y / 10 + .25 * drain_poor[:, None] + rng.normal(0, .12, (N, NY))
cond = np.where(score > .8, "poor", np.where(score > .45, "fair", "good"))
poor = cond == "poor"

# ---- expected crashes ----
base = np.select([rc == "NH", rc == "SH"], [.38, .30], .22)[:, None]
f_curve = 1 + np.where(curve, np.where(R < 100, 1.4, np.where(R < 200, .9, .45)), 0)
f_over = np.clip(1 + np.where(curve, .12 * np.maximum(0, (v85 - safe_dry) / 10), 0), 1, 1.8)
f_static = (f_curve * f_over * (v85 / 70) ** 1.5 * np.select([hilly, rolling], [1.1, 1.05], 1.0) *
            (1 + .12 * jct / length) * (1 + .3 * village + .1 * school) *
            np.where(sh >= 1, .9, np.where(sh > 0, 1.0, 1.15)) *
            pd.Series(cfg).map({"single": 1.2, "intermediate": 1.15, "two_lane": 1.0, "four_lane_divided": .7}).values *
            (1 + .2 * crest) * (1 + .15 * fogc) * (1 + .08 * drain_poor) * (1 + .5 * (heavy - .2)) * (1 + 1.5 * slow))
yf = (1 + .012 * t) * np.where(years == 2020, .80, np.where(years == 2021, .93, 1.0))
lam = (base * length[:, None] * (aadt_y / 5000) ** .6 * f_static[:, None] * np.where(poor, 1.12, 1) *
       np.where((surf == "gravel_wbm")[:, None], 1.25, 1) * u[:, None] * yf[None, :] *
       rng.gamma(8, 1 / 8, (N, NY)))
CAL = .85                                                         # global calibration knob
lam *= CAL
s_night = (.30 + .08 * (~lit) + .03 * (rc == "NH"))[:, None]
mn = np.where(chev, .75, 1) * np.where(stud, .88, 1) * np.where(sign, .95, 1) * np.where(rumb, .92, 1) * np.where(chev, .93, 1)
md = np.where(sign, .95, 1) * np.where(rumb, .92, 1) * np.where(chev, .93, 1)
cnt_n = rng.poisson(lam * s_night * mn); cnt_d = rng.poisson(lam * (1 - s_night) * md)

# ---- crash-level records ----
DAY_H, DAY_W = np.arange(5, 19), np.array([.5, .8, 1, 1.1, 1, 1, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.5, 1.5])
NIT_H, NIT_W = np.array([19, 20, 21, 22, 23, 0, 1, 2, 3, 4]), np.array([1.6, 1.7, 1.6, 1.4, 1.1, .8, .6, .5, .5, .6])
MW = np.array([1.1, 1, 1, 1, 1.05, .9, .85, .85, .9, 1, 1.1, 1.15]); DW = np.array([1, .95, .95, .95, 1, 1.1, 1.1])
VEH = np.array(["two_wheeler", "car", "truck", "bus", "tractor_or_slow", "pedestrian"])
CAUSE = np.array(["over_speeding", "wrong_side_or_overtaking", "drunk_driving", "poor_visibility", "road_defect",
                  "animal_or_pedestrian_crossing", "other_human_error"])
pick = lambda W: (np.cumsum(W / W.sum(1, keepdims=True), 1) > rng.random((len(W), 1))).argmax(1)

def make(cells, night):
    n = len(cells); i, j = cells // NY, cells % NY
    hour = rng.choice(NIT_H if night else DAY_H, n, p=(NIT_W if night else DAY_W) / (NIT_W if night else DAY_W).sum())
    month = rng.choice(np.arange(1, 13), n, p=MW / MW.sum()); dow = rng.choice(7, n, p=DW / DW.sum())
    pr = np.where(np.isin(month, [6, 7, 8, 9]), np.clip(.30 * rain_y[i, j] / 1000, .05, .5), np.where(month == 10, .06, .03))
    pf = np.where(np.isin(month, [12, 1, 2]) & ((hour <= 10) | (hour >= 21)), np.clip(.08 + 1.5 * sfog[si[i]] * np.where(fogc[i], 3, 1), 0, .7), 0)
    pd_ = np.where(np.isin(month, [3, 4, 5, 6]) & fogc[i] & (hour >= 10) & (hour <= 18), .15, 0)
    r = rng.random(n)
    wx = np.where(r < pr, "rain", np.where(r < pr + pf, "fog", np.where(r < pr + pf + pd_, "dust", "clear")))
    wet = (wx == "rain") & (rng.random(n) < .95)
    vp = np.c_[twov[i] * 1.5, np.clip(1 - twov[i] - heavy[i] - slow[i], .05, 1), heavy[i] * .85 * 1.4, heavy[i] * .15 * 1.2,
               slow[i] * 1.3, .03 + .12 * village[i] + .05 * school[i]]
    veh = VEH[pick(vp)]
    low = np.isin(wx, ["fog", "dust"]); nt = np.full(n, night); unlit_n = nt & ~lit[i]
    z = (-1.62 + .022 * (v85[i] - 65) + .3 * nt + .15 * unlit_n + .5 * (veh == "pedestrian") +
         .35 * (veh == "two_wheeler") + .3 * (veh == "truck") + .25 * (veh == "bus") + .3 * low +
         .25 * (curve[i] & (R[i] < 150)) + .15 * hilly[i])
    fatal = rng.random(n) < sig(z); r2 = rng.random(n)
    sev = np.where(fatal, "fatal", np.where(r2 < .46, "serious", np.where(r2 < .88, "minor", "no_injury")))
    sp = np.clip(.66 + .7 * (v85[i] / limit[i] - 1), .35, .85)
    oth = np.c_[np.where(width[i] <= 5.5, 1.3, .9), .35 * (1 + 1.5 * nt), .4 * np.where(unlit_n, 2, .5) + 3 * low,
                .25 * (1 + poor[i, j]), .3 + 1.0 * village[i], np.full(n, 1.2)]
    oth = oth / oth.sum(1, keepdims=True) * (1 - sp)[:, None]
    cause = CAUSE[pick(np.c_[sp, oth])]
    heavyv = np.isin(veh, ["truck", "bus"])
    deaths = np.where(fatal, 1 + rng.poisson(.2 + .3 * heavyv), 0)
    inj = np.select([fatal, sev == "serious", sev == "minor"], [rng.poisson(.8, n), 1 + rng.poisson(.4, n), 1 + rng.poisson(.3, n)], 0)
    return pd.DataFrame(dict(cell=cells, i=i, j=j, year=years[j], month=month, day_of_week=dow, hour=hour,
                             light="night" if night else np.where(np.isin(hour, [5, 6, 18]), "dawn_dusk", "day"),
                             weather=wx, road_surface=np.where(wet, "wet", "dry"), severity=sev, deaths=deaths,
                             injured=inj, primary_vehicle=veh, cause=cause))

cn = np.repeat(np.arange(N * NY), cnt_n.ravel()); cd = np.repeat(np.arange(N * NY), cnt_d.ravel())
cr = pd.concat([make(cd, False), make(cn, True)], ignore_index=True).sort_values(["cell", "hour"]).reset_index(drop=True)
cr["crash_id"] = [f"C{x:06d}" for x in range(1, len(cr) + 1)]
cr["stretch_id"] = [f"SYN-{x + 1:05d}" for x in cr["i"]]

def agg(mask):
    return np.bincount(cr.loc[mask, "cell"], minlength=N * NY).reshape(N, NY)
sv = cr["severity"]
A = dict(crashes_total=agg(cr.cell >= 0), fatal_crashes=agg(sv == "fatal"), serious_crashes=agg(sv == "serious"),
         minor_crashes=agg(sv == "minor"), night_crashes=agg(cr.light == "night"), wet_crashes=agg(cr.road_surface == "wet"),
         fog_dust_crashes=agg(cr.weather.isin(["fog", "dust"])), two_wheeler_crashes=agg(cr.primary_vehicle == "two_wheeler"),
         pedestrian_crashes=agg(cr.primary_vehicle == "pedestrian"), truck_bus_crashes=agg(cr.primary_vehicle.isin(["truck", "bus"])),
         overspeed_crashes=agg(cr.cause == "over_speeding"))
deaths = np.bincount(cr.cell, weights=cr.deaths, minlength=N * NY).reshape(N, NY).astype(int)
injured = np.bincount(cr.cell, weights=cr.injured, minlength=N * NY).reshape(N, NY).astype(int)
fs = A["fatal_crashes"] + A["serious_crashes"]

# ---- export stretch-year table ----
J = np.arange(EXP0 - Y0, EXP1 - Y0 + 1); ny = len(J)
S = lambda a: np.repeat(a, ny)                       # static, stretch-major
D = lambda a: a[:, J].ravel()                        # dynamic
prev = lambda a: np.stack([a[:, j - 3:j].sum(1) for j in J], 1).ravel()
nxt = np.stack([fs[:, j + 1] for j in J], 1).ravel()
miss = lambda p, shape=None: rng.random(N if shape is None else shape) < p
m_rad = S(miss(np.where(rc == "DR", .12, .06))); m_sh = S(miss(.08)); m_hv = S(miss(.07)); m_gr = S(miss(.10))
m_v85 = S(miss(.25)); m_aadt = rng.random(N * ny) < .04
nanify = lambda a, m: np.where(m, np.nan, a)
df = pd.DataFrame({
    "stretch_id": S(np.array([f"SYN-{x + 1:05d}" for x in range(N)])), "state": S(state), "year": np.tile(years[J], N),
    "road_class": S(rc), "terrain": S(terr), "length_km": S(length), "lane_config": S(cfg), "carriageway_width_m": S(width),
    "shoulder_width_m": nanify(S(sh), m_sh), "shoulder_paved": S(sh_paved), "posted_speed_limit_kmh": S(limit.astype(int)),
    "v85_speed_kmh": nanify(S(v85), m_v85), "junction_count": S(jct), "village_crossing": S(village),
    "school_or_market_nearby": S(school), "street_lit": S(lit), "surface_type": S(surf), "surface_age_years": D(age_y),
    "surface_condition": D(cond), "drainage_poor": S(drain_poor), "min_curve_radius_m": nanify(S(np.round(R)), m_rad),
    "is_curve": np.where(m_rad, np.nan, S(curve).astype(float)), "superelevation_pct": nanify(S(np.round(e_act, 1)), m_rad),
    "safe_speed_dry_kmh": np.where(S(curve) & ~m_rad, S(np.round(safe_dry)), np.nan),
    "max_gradient_pct": nanify(S(np.round(grad, 1)), m_gr), "blind_crest": S(crest), "fog_dust_corridor": S(fogc),
    "aadt": nanify(np.round(D(aadt_y)), m_aadt), "heavy_vehicle_share": nanify(np.round(S(heavy), 3), m_hv),
    "two_wheeler_share": nanify(np.round(S(twov), 3), m_hv), "slow_vehicle_share": nanify(np.round(S(slow), 3), m_hv),
    "annual_rainfall_mm": np.round(D(rain_y)), "has_chevrons": D(chev), "has_solar_studs": D(stud),
    "has_rumble_strips": D(rumb), "has_speed_signs": D(sign)})
for key, a in A.items(): df[key] = D(a)
df["deaths"], df["injured"] = D(deaths), D(injured)
df["fatal_serious_crashes"] = D(fs); df["crashes_prev_3y"] = prev(A["crashes_total"]); df["fatal_serious_prev_3y"] = prev(fs)
df["next_year_fatal_serious_crashes"] = nxt; df["label_next_year_fatal_or_serious"] = (nxt > 0).astype(int)
for c in df.select_dtypes("bool"): df[c] = df[c].astype(int)
df.to_csv(f"{OUT}/stretch_year_dataset.csv", index=False)
cr[["crash_id", "stretch_id", "year", "month", "day_of_week", "hour", "light", "weather", "road_surface", "severity",
    "deaths", "injured", "primary_vehicle", "cause"]].to_csv(f"{OUT}/crash_records.csv", index=False)
print("rows", len(df), "crashes", len(cr))
