// Included by eaenginesim.cpp: designs a whole engine from the few numbers of a data sheet, then adjusts what makers do not
// publish until power and torque are the declared ones. design() is the same as docs/js/designer.js: keep them equal
// (tools/check-design.mjs compares them).

// ---------------------------------------------------------------- layouts
struct LayoutDef { const char* id; char kind; int n; float v, fire[16], uneven; };      // kind: I inline, V, B flat
static const LayoutDef LAYOUTS[] = {
  {"i1", 'I', 1, 0, {0}, 0}, {"i2", 'I', 2, 0, {0, 270}, 0}, {"i2-360", 'I', 2, 0, {0, 360}, 0}, {"v2", 'V', 2, 45, {0, 315}, 0}, {"l2", 'V', 2, 90, {0, 270}, 0}, {"b2", 'B', 2, 180, {0, 360}, 0},
  {"i3", 'I', 3, 0, {0, 480, 240}, 0}, {"i4", 'I', 4, 0, {0, 540, 180, 360}, 0}, {"i4x", 'I', 4, 0, {0, 450, 270, 540}, 0}, {"v4", 'V', 4, 90, {0, 90, 290, 380}, 0}, {"b4", 'B', 4, 180, {0, 360, 180, 540}, 0.28f},
  {"i5", 'I', 5, 0, {0, 144, 576, 288, 432}, 0}, {"i6", 'I', 6, 0, {0, 480, 240, 600, 120, 360}, 0}, {"v6", 'V', 6, 60, {0, 120, 240, 360, 480, 600}, 0}, {"b6", 'B', 6, 180, {0, 360, 240, 600, 480, 120}, 0},
  {"v8", 'V', 8, 90, {0, 630, 270, 180, 450, 360, 540, 90}, 0}, {"v8f", 'V', 8, 90, {0, 270, 540, 90, 180, 450, 360, 630}, 0},
  {"v10", 'V', 10, 72, {0, 648, 144, 72, 576, 504, 288, 216, 432, 360}, 0}, {"v10-90", 'V', 10, 90, {0, 630, 288, 198, 432, 342, 576, 486, 144, 54}, 0},
  {"v12", 'V', 12, 60, {0, 300, 480, 60, 240, 540, 600, 180, 120, 420, 360, 660}, 0}, {"f12", 'V', 12, 180, {0, 180, 480, 660, 240, 420, 600, 60, 120, 300, 360, 540}, 0},
  {"v6-90", 'V', 6, 90, {0, 120, 240, 360, 480, 600}, 0}, {"v6-90u", 'V', 6, 90, {0, 630, 480, 390, 240, 150}, 0}, {"v10-68", 'V', 10, 68, {0, 652, 288, 220, 432, 364, 576, 508, 144, 76}, 0}, {"v12-65", 'V', 12, 65, {0, 300, 480, 60, 240, 540, 600, 180, 120, 420, 360, 660}, 0},
  {"v6-120", 'V', 6, 120, {0, 600, 480, 360, 240, 120}, 0}, {"v6-80", 'V', 6, 80, {0, 640, 480, 400, 240, 160}, 0}, {"v6-75", 'V', 6, 75, {0, 120, 240, 360, 480, 600}, 0}, {"w12", 'V', 12, 72, {0, 300, 480, 60, 240, 540, 600, 180, 120, 420, 360, 660}, 0},
  {"v4-twin", 'V', 4, 90, {0, 90, 0, 90}, 0}, {"v4-bang", 'V', 4, 90, {0, 90, 180, 270}, 0}, {"v4-even", 'V', 4, 90, {0, 450, 180, 270}, 0}, {"v5", 'V', 5, 75.5f, {0, 75.5f, 255.5f, 435.5f, 360}, 0},
  {"w16", 'V', 16, 90, {0, 315, 180, 495, 450, 45, 630, 225, 270, 585, 90, 405, 540, 135, 360, 675}, 0},
};
enum { LAYOUT_COUNT = sizeof LAYOUTS / sizeof LAYOUTS[0] };

// bank, firing angle, exhaust line and header pair of every cylinder
static void layCylinders(const LayoutDef& L, CylIn* out) {
  int order[16], n = L.n, two = L.kind != 'I'; for (int i = 0; i < n; i++) order[i] = i;
  for (int i = 1; i < n; i++) for (int j = i; j > 0 && L.fire[order[j]] < L.fire[order[j - 1]]; j--) { int t = order[j]; order[j] = order[j - 1]; order[j - 1] = t; }
  for (int k = 0; k < n; k++) { int i = order[k]; out[i] = {two ? (i & 1 ? -L.v / 2 : L.v / 2) : 0, L.fire[i], (float)(two ? (i & 1) : n > 3 ? (k & 1) : 0), 0}; }
  int g = 0;
  for (int side = 0; side < (two ? 2 : 1); side++) {      // 4-2-1 headers join the cylinders that fire one turn apart
    int m = 0, seen = 0; for (int i = 0; i < n; i++) m += !two || (i & 1) == side; int half = (m + 1) / 2;
    for (int k = 0; k < n; k++) { int i = order[k]; if (two && (i & 1) != side) continue; out[i].group = (float)(g + seen % half); seen++; }
    g += half;
  }
}

// ---------------------------------------------------------------- design
struct Spec {                                             // what is known; 0 (or -1 for the last three) means "choose for me"
  LayoutDef lay; float cc, bore, stroke, cr, redline, idle, kw, kwAt, nm, nmAt, nmTo, boost, mass, topSpeed, style; int air, fuel, heads, exhaust, place, itb, cross;
};
static inline float dRound(float v, float s) { return (float)(__builtin_floor((double)v / s + 0.5) * s); }
static inline float dCbrt(float x) { return f_pow(x, 1.0f / 3); }

static void design(const Spec& s, float* P) {
  const int n = s.lay.n, two = s.lay.kind != 'I', diesel = s.fuel == 2, turbo = s.air > 0, h2 = s.heads == 2, open = s.exhaust == 2, quiet = s.exhaust == 0, known = s.bore > 0;
  const float c = f_clamp(s.style, 0, 1), b = turbo ? s.boost : 0, vc = s.cc / n, small = f_clamp((330 - vc) / 280, 0, 1), race = f_max(0, c - 0.6f) / 0.4f, itFuel = s.fuel == 0;
  auto set = [&](int i, float v) { P[i] = v; };
  // bottom end
  float bs = diesel ? 0.92f : 0.94f + 0.22f * c + 0.45f * race + 0.65f * race * race + 0.10f * small; if (h2 && !diesel) bs += 0.10f;
  const float bore = known ? s.bore : dCbrt(4 * vc * 1000 * bs / PI), stroke = s.stroke > 0 ? s.stroke : bore / bs;
  const float sp = (diesel ? 13.2f + 2 * c : 15.6f + 6.0f * c + 3.6f * race) * (h2 ? 0.93f : 1), red = s.redline > 0 ? s.redline : dRound(f_clamp(sp * 30000 / stroke, 2200, 19500), 100);
  const float cr = diesel ? 16.5f - 1.2f * c : f_clamp((10.4f + 2.2f * c + 0.8f * race) - 1.75f * b * (itFuel ? 1 : 0.6f) + (itFuel ? 0 : 1.0f), 7.5f, 15.5f);
  // head
  const float big = 0.03f * race, dIn = bore * (h2 ? 0.485f : 0.375f + big), dEx = bore * (h2 ? 0.395f : 0.325f + big * 0.7f), dur = 188 + 52 * c + 22 * race - (diesel ? 14 : 0) - 8 * b;
  const float lift = dIn * (h2 ? 0.225f + 0.04f * c : 0.25f + 0.085f * c), lsa = 113 - 8 * c + (turbo ? 2 : 0);
  // ducts
  const float peak = red * (diesel ? 0.62f : 0.72f + 0.1f * c), tq = red * (0.55f + 0.17f * c), area = vc * red / 60 * 2 / (68 + 22 * c) * 10;
  const float runD = f_clamp(f_sqrt(4 * area * 10 / PI), bore * 0.3f, bore * 0.62f), runLen = f_clamp(1750000 / tq - 60, 70, 520) * (turbo ? 0.75f : 1), evo = 40 + 38 * c;
  const float priFull = f_clamp((850 * (180 + evo) / peak - 3) * 25.4f, 260, 950), priLen = priFull * (turbo ? 0.5f : 1), priIn = priFull / 25.4f;
  const float priD = f_clamp(f_sqrt(vc / ((priIn + 3) * 25)) * 2.1f * 25.4f * (turbo ? 0.94f : 1), bore * 0.28f, bore * 0.6f);
  const int lines = two && n >= 6 ? 2 : 1; const float flow = s.cc * red / 1e6f * (1 + 0.8f * b), pipe = f_clamp(17.5f * f_sqrt(flow / lines) * (0.95f + 0.25f * c), 22, 100);
  static const float PL[3][3] = {{1, 1, 1}, {0.5f, 0.45f, 0.8f}, {0.27f, 0.25f, 0.65f}};      // engine in front, in the middle, at the back
  const float *pl = PL[s.place], litre = dCbrt(s.cc / 2000);
  const int it = s.itb >= 0 ? s.itb : known || turbo ? 0 : c > 0.72f ? 1 : 0; const float thr = it ? runD * 1.05f : f_clamp(15.2f * f_sqrt(flow / (1 + 0.55f * b)) * (0.95f + 0.2f * c), 16, 120);
  const int phased = c > 0.1f && c < 0.75f && !h2 && !diesel;

  set(P_bore, dRound(bore, 0.1f)); set(P_stroke, dRound(stroke, 0.1f)); set(P_rod, dRound(stroke * (1.62f + 0.25f * c + 0.3f * race), 0.5f)); set(P_cr, s.cr > 0 ? s.cr : dRound(cr, 0.1f));
  set(P_nIn, h2 ? 1 : 2); set(P_nEx, h2 ? 1 : 2); set(P_dIn, dRound(dIn, 0.1f)); set(P_dEx, dRound(dEx, 0.1f)); set(P_headFlow, dRound(0.94f + 0.2f * c + 0.06f * race, 0.01f));
  set(P_inDur, dRound(dur + (h2 ? 8 : 0), 1)); set(P_inLift, dRound(lift, 0.1f)); set(P_inCtr, dRound(lsa - 2 - 2 * c + (phased ? 7 : 0), 1)); set(P_exDur, dRound(dur + (h2 ? 10 : -3), 1)); set(P_exLift, dRound(lift * 0.94f, 0.1f)); set(P_exCtr, dRound(lsa + 2, 1)); set(P_camShape, dRound(2.2f + 0.5f * c, 0.1f));
  set(P_vvt, phased ? 25 : 0); set(P_vvtLo, dRound(red * 0.28f, 50)); set(P_vvtHi, dRound(red * 0.75f, 50)); set(P_vvl, 0); set(P_vvlRpm, dRound(red * 0.68f, 50)); set(P_vvlDur, 32); set(P_vvlLift, 2);
  set(P_itb, (float)it); set(P_runLen, dRound(runLen, 5)); set(P_runDia, dRound(runD, 0.5f)); set(P_runTaper, it ? 1.18f : 1.08f); set(P_plenVol, dRound(f_clamp(s.cc / 1000 * (turbo ? 1.2f : 1.5f) + 0.2f, 0.15f, 14), 0.05f)); set(P_thrDia, dRound(thr, 0.5f));
  set(P_ductLen, dRound(f_clamp(180 + 260 * dCbrt(s.cc / 1600), 120, 600), 10)); set(P_ductDia, dRound(f_clamp(thr * (it ? f_sqrt((float)n) * 0.8f : 1.12f), 20, 170), 1)); set(P_boxVol, dRound(f_clamp(s.cc / 1000 * 3, 0.4f, 20), 0.1f)); set(P_filterFlow, dRound(0.7f + 0.35f * c, 0.05f));
  const int four = n == 4 && !turbo && c > 0.45f;
  set(P_exMode, lines == 2 ? 2 : four ? 3 : n == 1 && open ? 0 : 1); set(P_cross, s.cross >= 0 ? s.cross : lines == 2 && !quiet && n >= 8 ? (c > 0.45f ? 2 : 1) : lines == 2 && !quiet && s.place == 2 && !turbo ? 2 : 0);
  set(P_priLen, dRound(four && lines == 1 ? priLen * 0.62f : priLen, 5)); set(P_priDia, dRound(priD, 0.5f)); set(P_priTaper, 1); set(P_priUneven, s.lay.uneven > 0 && c < 0.7f ? s.lay.uneven : 0); set(P_secLen, dRound(priLen * 0.55f, 5)); set(P_secDia, dRound(priD * 1.22f, 0.5f));
  set(P_colLen, dRound(f_clamp(260 + 520 * litre, 150, 1000) * (open ? f_clamp(0.75f / pl[0], 0.5f, 1) * pl[0] : pl[0]), 10)); set(P_colDia, dRound(pipe, 0.5f)); set(P_cat, open || (c > 0.8f && !known) ? 0 : 1);
  set(P_midLen, dRound(f_clamp(220 + 760 * litre, 150, 1600) * (open ? f_clamp(0.6f / pl[1], 0.4f, 1) * pl[1] : pl[1]), 10));
  set(P_mufVol, open ? 0 : dRound(f_clamp((quiet ? 11 : 4) * f_sqrt(s.cc / 2000), 0.3f, 22), 0.1f)); set(P_mufType, quiet && !diesel ? 1 : 0); set(P_mufAbs, open ? 0.06f : quiet ? 0.6f : 0.2f);
  set(P_tailLen, dRound(f_clamp(300 * litre, 120, 500) * (open ? 0.8f : 1) * pl[2], 10)); set(P_pipeGap, s.place == 2 ? 0.12f : 0.4f); set(P_tailDia, dRound(pipe * (quiet ? 0.86f : 0.98f), 0.5f)); set(P_tailTaper, open && c > 0.6f ? 1.25f : 1);
  const float comp = 10.7f * f_sqrt(flow);
  set(P_forced, (float)s.air); set(P_boost, dRound(b > 0 ? b : 0.8f, 0.05f)); set(P_boostTop, 0); set(P_boostFrom, 0.55f); set(P_compDia, dRound(f_clamp(comp, 26, 110), 0.5f)); set(P_turbArea, dRound(f_clamp(flow * 0.13f, 0.4f, 40), 0.1f)); set(P_turboJ, dRound(f_clamp(2.8f * f_pow(comp / 54, 4.5f), 0.1f, 90), 0.05f)); set(P_icEff, 0.75f);
  set(P_scRatio, 2.36f); set(P_scDisp, dRound(s.cc / 1000 * 0.246f * (1 + b), 0.01f)); set(P_scKind, 1); set(P_bov, open ? 2 : 1); set(P_antilag, 0);
  set(P_fuel, (float)s.fuel); set(P_ron, c > 0.75f ? 102 : c > 0.3f ? 98 : 95); set(P_lamIdle, 1); set(P_lamPart, 1); set(P_lamFull, turbo ? 0.84f : 0.88f);
  set(P_ignAuto, 1); set(P_ca50, 8); set(P_advLow, 12); set(P_advMid, 28); set(P_advHigh, 34); set(P_advVac, 10); set(P_burnRate, h2 ? 1.08f : dRound(1 - 0.06f * c, 0.01f)); set(P_cyclic, 1);
  set(P_loud, 1); set(P_redline, red); set(P_limiter, quiet || diesel ? 0 : open ? 2 : 1); set(P_limHz, open && !quiet && !diesel ? 11 : 18); set(P_idle, s.idle > 0 ? s.idle : dRound(f_clamp(680 + 200 * c + 700 * small + f_max(0, dur + (h2 ? 8 : 0) - 208) * 7 + 1700 * race * race * race, 600, 4500), 10)); set(P_pops, quiet || diesel ? 0 : dRound(0.15f + 0.6f * c, 0.05f)); set(P_fuelCut, 1);
  set(P_friction, dRound(1.04f - 0.16f * c - 0.05f * race, 0.01f)); set(P_ambT, 293); set(P_ambP, 1.013f);
  set(P_inertia, dRound(f_max(0.008f, 0.112f * f_pow(s.cc / 2000, 1.35f) * (1.5f - 0.85f * c - 0.25f * race) * (n == 1 ? 2.9f : n == 2 ? 1.9f : 1) * (diesel ? 1.7f : 1)), 0.0005f));
  // the vehicle around it, for whoever wants one
  const float kw = s.cc / 1000 * (55 + 60 * c) * (1 + b); const int bike = s.cc < 1300 && (n <= 2 || c > 0.55f) && !(s.mass > 400);
  set(P_mass, s.mass > 0 ? s.mass : dRound(bike ? 150 + s.cc * 0.09f : f_clamp(780 + 2.1f * kw + (diesel ? 150 : 0) - 380 * race, 620, 2100), 10)); set(P_cda, bike ? 0.36f : 0.62f); set(P_wheelR, 0.31f);
  const float vmax = s.topSpeed > 0 ? s.topSpeed / 3.6f : f_clamp(dCbrt(kw * 1000 * 0.85f / (0.6f * P[P_cda])), 15, 105), g6 = red * PI / 30 * 0.31f / vmax / 1.02f / 4, ratio = bike ? 2.6f : 4.4f, k[6] = {1, bike ? 0.76f : 0.655f, bike ? 0.615f : 0.47f, bike ? 0.515f : 0.36f, bike ? 0.443f : 0.285f, 1 / ratio};
  set(P_shiftKind, bike || c > 0.75f ? 0 : 2); set(P_shiftMs, bike ? 90 : c > 0.75f ? 140 : dRound(520 - 200 * c, 10)); set(P_gears, 6); set(P_g7, 0); set(P_g8, 0); set(P_finalG, 4); for (int i = 0; i < 6; i++) set(P_g1 + i, dRound(g6 * ratio * k[i], 0.001f));
}

// Fills the gaps of a data sheet: how wild the engine is, and how much boost it must have.
static void specComplete(Spec& s) {
  const float n = (float)s.lay.n; if (s.bore > 0 && s.stroke > 0) s.cc = PI / 4 * s.bore * s.bore * s.stroke * n / 1000; else if (s.cc <= 0) s.cc = 500 * n;
  if (s.cc > 0 && s.bore > 0 && s.stroke <= 0) s.stroke = s.cc * 1000 / n / (PI / 4 * s.bore * s.bore);
  if (s.cc > 0 && s.stroke > 0 && s.bore <= 0) s.bore = f_sqrt(s.cc * 1000 / n / (PI / 4 * s.stroke));
  const float L = s.cc / 1000, nmL = s.nm > 0 ? s.nm / L : s.kw > 0 && s.kwAt > 0 ? s.kw * 9549 / s.kwAt * 1.12f / L : 0;
  if (s.boost <= 0) s.boost = s.air > 0 ? (nmL > 0 ? f_clamp(nmL / (s.fuel == 2 ? 92 : 107) - 1, 0.2f, 2.8f) : 0.8f) : 0;
  if (s.style < 0) {
    if (s.fuel == 2) s.style = 0.2f;
    else if (s.kw > 0) s.style = f_clamp((s.kw / 0.7355f / L / (1 + 0.9f * s.boost) - 50) / 88, 0.03f, 1);
    else if (s.redline > 0 && s.stroke > 0) s.style = f_clamp((s.redline * s.stroke / 30000 - 15.6f) / 8, 0.03f, 1);
    else s.style = 0.35f;
    if (s.air == 0 && s.bore > 0 && s.style > 0.88f && s.style < 0.97f) s.style = 0.88f;
  }
}

// ---------------------------------------------------------------- matching
// Full-throttle torque at a fixed speed. The engine must have been built already. cold: it was not running just before.
static float dynoPoint(Engine& e, float rpm, int cold) {
  float* P = e.P; P[P_mode] = 2; P[P_holdRpm] = rpm; P[P_throttle] = 1; P[P_ignition] = 1; P[P_starter] = 0; P[P_clutchIn] = 1; e.omega = rpm * 0.104719755f; e.running = 1;
  const float cyc = 120 / rpm; const int turbo = P[P_forced] > 0.5f && P[P_forced] < 1.5f; int steps = (int)(e.sr * f_max(cyc * (turbo ? 14.0f : 9.0f + 5 * cold), turbo ? 0.12f : 0.06f));
  for (; steps > 0; steps -= 256) if (e.run(256) < 0) return 0;
  auto mean = [&](int want) { float sum = 0, last = e.T_[T_cycles]; int n = 0; for (int k = 0; k < 20000 && n < want; k++) { if (e.run(64) < 0) return 0.0f; if (e.T_[T_cycles] != last) { last = e.T_[T_cycles]; sum += e.T_[T_torque]; n++; } } return n ? sum / n : 0.0f; };
  if (!turbo) return mean(4);
  float a = mean(6), b = a; for (int k = 0, still = 0; k < 40 && still < 2; k++) { b = mean(6); still = f_abs(b - a) < 0.005f * f_abs(b) ? still + 1 : 0; a = b; }      // until the turbo has stopped speeding up
  return b;
}
struct Matcher {
  Engine& e; float rate; float nm, nmAt, nmTo, tp, kwAt, red; float base[6]; int tries;
  void apply(const float* x) {                             // head flow, cam length, runner length, friction
    e.P[P_headFlow] = f_clamp(x[0], 0.6f, 1.6f); e.P[P_inDur] = f_clamp(base[1] + x[1] * 100, 165, 285); e.P[P_exDur] = f_clamp(base[2] + x[1] * 100, 165, 285); e.P[P_runLen] = f_clamp(base[3] * x[2], 60, 700); e.P[P_friction] = f_clamp(x[3], 0.5f, 1.9f); e.build(rate, 0);
  }
  float cost(const float* x) {
    apply(x); tries++; const float t1 = dynoPoint(e, nmAt, 1), t2 = dynoPoint(e, kwAt, 0), t0 = dynoPoint(e, red * 0.45f, 0); float v = 3 * (t1 / nm - 1) * (t1 / nm - 1) + 3 * (t2 / tp - 1) * (t2 / tp - 1), over = f_max(0, t0 / nm - 1.0f), under = f_max(0, 0.72f - t0 / nm);
    if (red * 0.45f < nmAt * 0.93f) v += 2 * over * over + 0.6f * under * under;
    static const float lo[4] = {0.75f, -0.25f, 0.5f, 0.7f}, hi[4] = {1.35f, 0.3f, 1.7f, 1.4f}; for (int i = 0; i < 4; i++) { float d = f_max(0, lo[i] - x[i]) + f_max(0, x[i] - hi[i]); v += d * d * 0.15f; }
    return v;
  }
  void natural(int evals) {                                // Nelder and Mead's simplex over the four numbers
    float X[5][4], V[5], step[4] = {0.12f, 0.1f, 0.25f, 0.15f}; for (int i = 0; i < 5; i++) { X[i][0] = base[0]; X[i][1] = 0; X[i][2] = 1; X[i][3] = base[4]; if (i) X[i][i - 1] += step[i - 1]; V[i] = cost(X[i]); }
    auto sort = [&] { for (int i = 1; i < 5; i++) for (int j = i; j > 0 && V[j] < V[j - 1]; j--) { float t = V[j]; V[j] = V[j - 1]; V[j - 1] = t; for (int k = 0; k < 4; k++) { t = X[j][k]; X[j][k] = X[j - 1][k]; X[j - 1][k] = t; } } };
    while (tries < evals) {
      sort(); if (V[0] < 0.0004f) break;
      float c[4], a[4], b[4]; for (int k = 0; k < 4; k++) { c[k] = 0; for (int i = 0; i < 4; i++) c[k] += X[i][k] / 4; }
      auto at = [&](float t, float* o) { for (int k = 0; k < 4; k++) o[k] = c[k] + t * (X[4][k] - c[k]); return cost(o); };
      auto keep = [&](const float* x, float v) { for (int k = 0; k < 4; k++) X[4][k] = x[k]; V[4] = v; };
      const float r = at(-1, a);
      if (r < V[0]) { float q = at(-1.8f, b); if (q < r) keep(b, q); else keep(a, r); } else if (r < V[3]) keep(a, r);
      else { float q = at(r < V[4] ? -0.5f : 0.5f, b); if (q < f_min(r, V[4])) keep(b, q); else for (int i = 1; i < 5; i++) { for (int k = 0; k < 4; k++) X[i][k] = X[0][k] + 0.5f * (X[i][k] - X[0][k]); V[i] = cost(X[i]); } }
    }
    sort(); float x[4]; for (int k = 0; k < 4; k++) x[k] = X[0][k];
    for (int k = 0; k < 9; k++) {                          // last touch: friction moves the whole curve, the head its upper end
      apply(x); const float et = 1 - dynoPoint(e, nmAt, 1) / nm, ep = 1 - dynoPoint(e, kwAt, 0) / tp; if (f_abs(et) < 0.006f && f_abs(ep) < 0.006f) break;
      if ((ep < -0.01f && x[0] < 0.68f) || (et < -0.01f && x[3] > 1.7f)) { e.P[P_thrDia] *= 0.93f; e.P[P_burnRate] = f_max(e.P[P_burnRate] * 0.97f, 0.75f); }      // an old engine behind a small carburettor
      x[3] = f_clamp(x[3] - (et + ep) * 4, 0.5f, 1.9f); x[0] = f_clamp(x[0] * (1 + (ep - et) * 1.4f), 0.6f, 1.6f);
    }
    apply(x);
  }
  void charged(int rounds) {                               // boost for the torque, boost at the red line for the power
    float* P = e.P; const int blower = P[P_forced] > 1.5f; const float end = nmTo > nmAt ? nmTo : nmAt, mid = nmTo > nmAt ? nmAt * 0.4f + nmTo * 0.6f : nmAt;
    const float from = f_clamp(f_max(f_min((end + 100) / red, kwAt / red - 0.22f), mid / red + 0.01f), 0.3f, 0.97f), w = (kwAt / red - from) / (1 - from); float b = P[P_boost], top = b * f_clamp(tp / nm, 0.5f, 1.05f), hf = f_clamp(base[0] + 0.1f, 0.95f, 1.3f), dur = 0, area = P[P_turbArea], J = P[P_turboJ], comp = P[P_compDia]; const float area0 = area;
    for (int k = 0; k <= rounds; k++) {
      P[P_boost] = b; P[P_boostTop] = top; P[P_boostFrom] = from; P[P_headFlow] = hf; P[P_inDur] = base[1] + dur; P[P_exDur] = base[2] + dur; P[P_turbArea] = area; P[P_turboJ] = J; P[P_compDia] = comp; e.build(rate, 0); if (k == rounds) break;
      const float lo = dynoPoint(e, nmAt, 1), t1 = mid > nmAt ? dynoPoint(e, mid, 0) : lo, bm = e.T_[T_boost], t2 = dynoPoint(e, kwAt, 0), pw = e.T_[T_boost], rm = nm / f_max(t1, 1.0f), rp = tp / f_max(t2, 1.0f); if (f_abs(rm - 1) < 0.008f && f_abs(rp - 1) < 0.008f && (lo > nm * 0.93f || blower || k > rounds - 4)) break;
      const float asked = w > 0.12f ? b * (1 - w) + top * w : b, want = f_clamp((1 + asked) * (1 + (rp - 1) * 0.85f) - 1, 0.05f, 3.2f);
      b = f_clamp((1 + b) * (1 + (rm - 1) * 0.85f) - 1, 0.1f, 3.2f); const float cap = f_max(1.3f * b, b + 0.25f), raw = w > 0.12f ? (want - b * (1 - w)) / w : want; top = w > 0.12f ? f_clamp(raw, 0.05f, cap) : f_clamp(want, 0.05f, 3.4f);
      if (w > 0.12f && raw > cap && rp > 1.01f && dur < 36) { dur += 6; hf = f_min(hf * 1.03f, 1.35f); }      // boost alone cannot do it: let the engine breathe more
      if (!blower && k < rounds - 3) { if (bm > b * 1.08f + 0.03f && area < area0 * 2.2f) { area *= 1.14f; comp *= 1.02f; } else if (lo < nm * 0.93f && area > area0 * 0.4f && bm < b * 1.03f) { area *= 0.88f; J *= 0.9f; } else if (pw < want * 0.93f && rp > 1.02f) { area *= 1.1f; comp *= 1.04f; } }
      if (blower && pw < want * 0.93f) P[P_scDisp] *= 1.06f;
      if (w <= 0.12f && f_abs(rp - 1) > 0.02f) hf = f_clamp(hf * (1 + (rp - 1) * 0.5f), 0.7f, 1.45f);
    }
  }
};
// Adjusts the engine that is loaded in e. Returns the largest error left, as a fraction (0.01 = 1 %), or -1 if there is nothing to match.
static float matchEngine(Engine& e, float rate, float kw, float kwAt, float nm, float nmAt, float nmTo) {
  if (kw <= 0 && nm <= 0) return -1;
  const float red = e.P[P_redline], keepCell = e.P[P_cellMm], keepRate = e.sr; Matcher m{e, rate, nm, nmAt, nmTo, 0, kwAt, red, {e.P[P_headFlow], e.P[P_inDur], e.P[P_exDur], e.P[P_runLen], e.P[P_friction], 0}, 0};
  if (m.kwAt <= 0) m.kwAt = red * 0.92f; if (m.nmAt <= 0) m.nmAt = m.kwAt * (e.P[P_forced] > 0.5f ? 0.5f : 0.72f);
  if (kw > 0) m.tp = kw * 9549.3f / m.kwAt; else m.tp = nm * (e.P[P_forced] > 0.5f ? 0.8f : 0.88f);
  if (nm <= 0) m.nm = m.tp * (e.P[P_forced] > 0.5f ? 1.25f : 1.12f);
  if (m.kwAt < m.nmAt * 1.03f) m.kwAt = m.nmAt * 1.03f;
  e.P[P_cellMm] = rate < 20000 ? 95.0f : rate < 30000 ? 62.0f : 32.0f; e.build(rate, 0);
  if (e.P[P_forced] > 0.5f) m.charged(18); else m.natural(38);
  const float a = f_abs(dynoPoint(e, m.nmTo > m.nmAt ? m.nmAt * 0.4f + m.nmTo * 0.6f : m.nmAt, 1) / m.nm - 1), b = f_abs(dynoPoint(e, m.kwAt, 0) / m.tp - 1);
  float* P = e.P; P[P_mode] = 0; P[P_throttle] = 0; P[P_clutchIn] = 0; P[P_cellMm] = keepCell; (void)keepRate; return f_max(a, b);
}
