// Included by eaenginesim.cpp: the C interface for games, and the exports used by the web page.

struct CarData { const char* id; const char* name; int ncyl; const float* cyl; int np; const unsigned char* pi; const float* pv; };
#include "cars.inc"

static int same(const char* a, const char* b) { while (*a && *a == *b) { a++; b++; } return *a == *b; }
static int paramIndex(const char* n) { for (int i = 0; i < P_COUNT; i++) if (same(P_NAMES[i], n)) return i; return -1; }

#if defined(__wasm__)
// ---------------------------------------------------------------- web page
static Engine g;
#define EXPORT(name) extern "C" __attribute__((export_name(#name), used))
EXPORT(es_init) void es_init() { g.init(); }
EXPORT(es_build) void es_build(float sr, int keep) { g.build(sr, keep); }
EXPORT(es_run) int es_run(int frames) { return g.run(frames); }
EXPORT(es_param_count) int es_param_count() { return P_COUNT; }
EXPORT(es_param_name) const char* es_param_name(int i) { return P_NAMES[i]; }
EXPORT(es_params) float* es_params() { return g.P; }
EXPORT(es_tele_count) int es_tele_count() { return T_COUNT; }
EXPORT(es_tele_name) const char* es_tele_name(int i) { return T_NAMES[i]; }
EXPORT(es_tele) float* es_tele() { return g.T_; }
EXPORT(es_cyl) float* es_cyl() { return (float*)g.cylIn; }
EXPORT(es_out) float* es_out(int ch) { return ch < 2 ? g.outEx[ch] : ch == 2 ? g.outIn : ch == 3 ? g.outMe : g.outBo; }
// an engine from its data sheet, for the page: numbers in the order of specIn, then es_spec() designs and matches it
static float specIn[24];
EXPORT(es_spec_in) float* es_spec_in() { return specIn; }
EXPORT(es_spec) float es_spec(int n, int kind, float v, float uneven, float rate, int match) {
  Spec s; const float* q = specIn; s.lay.kind = (char)kind; s.lay.n = n; s.lay.v = v; s.lay.uneven = uneven; for (int i = 0; i < n; i++) s.lay.fire[i] = g.cylIn[i].fire;
  s.cc = q[0]; s.bore = q[1]; s.stroke = q[2]; s.cr = q[3]; s.redline = q[4]; s.idle = q[5]; s.kw = q[6]; s.kwAt = q[7]; s.nm = q[8]; s.nmAt = q[9]; s.nmTo = q[10]; s.boost = q[11]; s.mass = q[12]; s.topSpeed = q[13]; s.style = q[14];
  s.air = (int)q[15]; s.fuel = (int)q[16]; s.heads = (int)q[17]; s.exhaust = (int)q[18]; s.place = (int)q[19]; s.itb = (int)q[20]; s.cross = (int)q[21];
  specComplete(s); design(s, g.P); g.P[P_ncyl] = (float)n; layCylinders(s.lay, g.cylIn); specIn[14] = s.style; specIn[11] = s.boost; specIn[0] = s.cc; if (!match) return 0;
  g.build(rate, 0); return matchEngine(g, rate, s.kw, s.kwAt, s.nm, s.nmAt, s.nmTo);
}
EXPORT(es_loudest) float es_loudest() { return g.loudest; }
EXPORT(es_seed) void es_seed(unsigned s) { g.rng.s = s | 1u; }
EXPORT(es_set_speed) void es_set_speed(float rpm) { g.omega = rpm * 0.104719755f; g.running = 1; }
EXPORT(es_retune) void es_retune() { g.buildTables(); g.fuelSetup(); }      // changes that keep the pipes as they are
EXPORT(es_cells) int es_cells() { int n = 0; for (int i = 0; i < g.npipe; i++) n += g.pipe[i].n; return n; }
// adjusts the engine that is loaded to a declared power and torque; returns the error left
EXPORT(es_match) float es_match(float rate, float kw, float kwAt, float nm, float nmAt, float nmTo) { return matchEngine(g, rate, kw, kwAt, nm, nmAt, nmTo); }
#if EAES_VISUALS
EXPORT(es_scope) float* es_scope() { return &g.scope[0][0]; }
EXPORT(es_watch) void es_watch(int on) { g.blind = !on; }
EXPORT(es_snap) float* es_snap() { return &g.snap[0][0]; }
// drawing data: [pipes, cells, then type, owner, cells for each pipe, then the temperature of every cell]
static float drawBuf[2 + 3 * MAXPIPE + SNC];
EXPORT(es_draw) float* es_draw() {
  drawBuf[0] = (float)g.npipe; int k = 2 + g.npipe * 3, n = 0;
  for (int i = 0; i < g.npipe; i++) {
    Pipe& p = g.pipe[i]; drawBuf[2 + i * 3] = (float)p.type; drawBuf[3 + i * 3] = (float)p.owner; drawBuf[4 + i * 3] = (float)p.n;
    for (int c = 0; c < p.n && n < SNC; c++, n++) drawBuf[k + n] = g.prs[p.off + c] / (g.rho[p.off + c] * R);
  }
  drawBuf[1] = (float)n; return drawBuf;
}
#endif
extern "C" void* memset(void* d, int c, __SIZE_TYPE__ n) { unsigned char* p = (unsigned char*)d; while (n--) *p++ = (unsigned char)c; return d; }
extern "C" void* memcpy(void* d, const void* s, __SIZE_TYPE__ n) { unsigned char* p = (unsigned char*)d; const unsigned char* q = (const unsigned char*)s; while (n--) *p++ = *q++; return d; }

#else
// ---------------------------------------------------------------- games
#include <atomic>
#include <mutex>
#include <new>
#include <cstdlib>
#include <cstdio>
#include <cstring>

struct eaes_engine {
  Engine e;
  float rate; int quality, div;
  // what the game asks for, read by the audio thread
  std::atomic<float> throttle, rpm, loadNm, loadJ, mix[EAES_SOURCES]; std::atomic<int> drive, on, wantQuality;      // drive: 0 against a load, 1 follows a speed, 2 whole car
  std::atomic<float> in[13]; float eff, ratio;
  std::mutex guard;                                  // held only while an engine is swapped
  // starting sequence, loudness, resampling between the simulation and the output
  int pipeAt; float pipeWas[13];                      // the exhaust as it left the factory, while another one is on
  int held = 0; int crank, dead; float level, peak, bright, body, air, gain, volume, best, lp[5], bs[5], hs[5]; float hist[5][4]; int phase;
  float late[5][64], gains[64]; double gainSum; int lateAt;      // the output waits for 64 samples, so that the volume can go down before a peak and not on it
  // published for the game thread
  std::atomic<float> st[22]; std::atomic<int> si[3];
};

static void s_build(eaes_engine* s, int keep) {
  s->quality = s->wantQuality; s->div = s->quality <= 0 ? 1 : s->quality == 1 ? 2 : 3;
  s->e.P[P_cellMm] = s->quality <= 0 ? 32.0f : s->quality == 1 ? 62.0f : 95.0f;
  if (!keep) s->pipeAt = 0;
  s->e.build(s->rate / s->div, keep); if (!keep) s->best = s->e.loudest;
  for (auto& h : s->hist) for (float& x : h) x = 0; s->phase = 0;
}
static void s_publish(eaes_engine* s) {
  const float* T = s->e.T_; const int run = T[T_running] > 0.5f; const float ef = s->eff, tq = run ? T[T_torque] : 0;
  // locked, the wheels get the engine's own torque and carry its inertia; slipping, they get what the clutch lets through
  const float lk = T[T_lock], crank = lk * tq + (1 - lk) * T[T_clutchTq], G = s->drive == 2 ? s->ratio : 0;
  const float v[22] = {T[T_rpm], tq, run ? T[T_power] : 0, T[T_boost], T[T_map], T[T_egt] - 273.0f, T[T_pop], s->e.P[P_redline], s->e.P[P_idle],
    crank * G * (crank > 0 ? ef : 2 - ef), lk * s->e.P[P_inertia] * G * G, G != 0 ? lk : 0, run ? T[T_fuelFlow] : 0, run ? T[T_air] : 0, T[T_shake], T[T_rpm] * s->e.P[P_ncyl] / 120, T[T_knock], 0,
    T[T_clutchMax] * f_abs(G), G != 0 ? s->e.omega / G : 0, tq * G * (tq > 0 ? ef : 2 - ef), s->e.P[P_inertia] * G * G};
  for (int i = 0; i < 22; i++) s->st[i].store(v[i], std::memory_order_relaxed);
  s->si[0] = run; s->si[1] = T[T_cut] > 0.5f; s->si[2] = T[T_shifting] > 0.5f;
}

eaes_engine* eaes_create(float rate, int quality) {
  void* m = std::malloc(sizeof(eaes_engine) + 64); if (!m) return nullptr;
  char* a = (char*)(((size_t)m + 64) & ~(size_t)63); a[-1] = (char)(a - (char*)m);
  eaes_engine* s = new (a) eaes_engine(); s->e.rng.s = 2463534242u ^ (unsigned)(size_t)m;
  s->rate = rate; s->wantQuality = quality; s->throttle = 0; s->rpm = 0; s->loadNm = 0; s->loadJ = 0; s->drive = 0; s->on = 0; s->crank = 0; s->dead = 0; s->level = s->peak = 1; s->bright = s->body = 0; s->air = 0.35f; for (int i = 0; i < 64; i++) { s->gains[i] = 0; for (int c = 0; c < 5; c++) s->late[c][i] = 0; } s->gainSum = 0; s->lateAt = 0;
  s->mix[0] = 1; s->mix[1] = 0.7f; s->mix[2] = 0.45f; s->mix[3] = 1; s->eff = 0.92f; s->ratio = 0; { eaes_input d; eaes_input_init(&d); eaes_update(s, &d); s->drive = 0; } s->e.init(); s_build(s, 0); s_publish(s); return s;
}
void eaes_destroy(eaes_engine* s) { if (!s) return; s->~eaes_engine(); char* a = (char*)s; std::free(a - (unsigned char)a[-1]); }
void eaes_set_quality(eaes_engine* s, int q) { s->wantQuality = q; }

int eaes_car_count(void) { return CAR_COUNT; }
const char* eaes_car_id(int i) { return i >= 0 && i < CAR_COUNT ? CARS[i].id : nullptr; }
const char* eaes_car_name(int i) { return i >= 0 && i < CAR_COUNT ? CARS[i].name : nullptr; }
int eaes_load_car(eaes_engine* s, const char* id) {
  for (int i = 0; i < CAR_COUNT; i++) if (same(CARS[i].id, id)) {
    const CarData& c = CARS[i]; std::lock_guard<std::mutex> l(s->guard); s->e.init();
    for (int k = 0; k < c.np; k++) s->e.P[c.pi[k]] = c.pv[k];
    s->e.P[P_ncyl] = (float)c.ncyl; for (int k = 0; k < c.ncyl; k++) s->e.cylIn[k] = {c.cyl[4 * k], c.cyl[4 * k + 1], c.cyl[4 * k + 2], c.cyl[4 * k + 3]};
    s_build(s, 0); s_publish(s); return 1;
  }
  return 0;
}
int eaes_load_text(eaes_engine* s, const char* t) {
  // lines of "name value"; "cyl bank fire line group" once per cylinder; # starts a comment
  if (!t) return 0; int n = 0, known = 0; std::lock_guard<std::mutex> l(s->guard); s->e.init();
  while (*t) {
    while (*t == ' ' || *t == '\n' || *t == '\r' || *t == '\t') t++;
    char w[24]; int k = 0; while (*t && *t != ' ' && *t != '\n' && *t != '\r' && *t != '\t') { if (k < 23) w[k++] = *t; t++; } w[k] = 0;
    float v[4] = {0, 0, 0, 0}; int c = 0;
    if (w[0] != '#') while (c < 4) { while (*t == ' ' || *t == '\t') t++; if (!((*t >= '0' && *t <= '9') || *t == '-' || *t == '.')) break; char* e; v[c++] = std::strtof(t, &e); t = e; }
    while (*t && *t != '\n') t++;
    if (same(w, "cyl") && c >= 2 && n < MAXCYL) { s->e.cylIn[n++] = {v[0], v[1], v[2], v[3]}; continue; }
    int i = c ? paramIndex(w) : -1; if (i >= 0) { s->e.P[i] = v[0]; known++; }
  }
  if (n) s->e.P[P_ncyl] = (float)n; if (!n || !known) s->e.init();
  s_build(s, 0); s_publish(s); return n && known;
}

int eaes_layout_count(void) { return LAYOUT_COUNT; }
const char* eaes_layout_id(int i) { return i >= 0 && i < LAYOUT_COUNT ? LAYOUTS[i].id : nullptr; }
void eaes_spec_init(eaes_spec* s) { *s = eaes_spec(); s->character = -1; s->individual_throttles = -1; s->exhaust = EAES_SPORT; s->valves = 4; }
float eaes_load_spec(eaes_engine* s, const eaes_spec* q) {
  Spec d; int found = 0;
  if (q->layout && q->layout[0]) { for (const LayoutDef& L : LAYOUTS) if (same(L.id, q->layout)) { d.lay = L; found = 1; } if (!found) return -1; }
  else {
    const int n = q->cylinders; if (n < 1 || n > MAXCYL) return -1; const float v = q->bank_angle; const char kind = v < 0.5f ? 'I' : v > 179.5f && n < 12 ? 'B' : 'V'; int given = 0; for (int i = 0; i < n; i++) given |= q->firing[i] != 0;
    if (given) { d.lay = {"", kind, n, v, {0}, 0}; for (int i = 0; i < n; i++) d.lay.fire[i] = q->firing[i]; found = 1; }
    else { for (int pass = 0; pass < 2 && !found; pass++) for (const LayoutDef& L : LAYOUTS) if (!found && L.n == n && (pass ? (L.kind == 'I') == (kind == 'I') : L.kind == kind && f_abs(L.v - v) < 1)) { d.lay = L; d.lay.v = v; found = 1; } if (!found) { d.lay = {"", kind, n, v, {0}, 0}; for (int i = 0; i < n; i++) d.lay.fire[i] = 720.0f * i / n; } }
  }
  d.cc = q->displacement_cc; d.bore = q->bore_mm; d.stroke = q->stroke_mm; d.cr = q->compression; d.redline = q->redline_rpm; d.idle = q->idle_rpm; d.kw = q->power_kw; d.kwAt = q->power_rpm; d.nm = q->torque_nm; d.nmAt = q->torque_rpm; d.nmTo = q->torque_rpm_to; d.boost = q->boost_bar; d.mass = d.topSpeed = 0; d.style = q->character;
  d.air = q->aspiration; d.fuel = q->fuel; d.heads = q->valves == 2 ? 2 : 4; d.exhaust = q->exhaust; d.place = q->place < 0 || q->place > 2 ? 0 : q->place; d.itb = q->individual_throttles; d.cross = -1;
  if (d.cc < 0 || d.bore < 0 || d.stroke < 0 || d.kw < 0 || d.nm < 0 || d.air < 0 || d.air > 3 || d.fuel < 0 || d.fuel > 3 || d.exhaust < 0 || d.exhaust > 2) return -1;
  specComplete(d); if (d.cc / d.lay.n < 15 || d.cc / d.lay.n > 3000) return -1;
  eaes_engine* t = eaes_create(24000, EAES_HIGH); if (!t) return -1; Engine& e = t->e;      // worked out aside: the running engine keeps running
  e.init(); design(d, e.P); e.P[P_ncyl] = (float)d.lay.n; layCylinders(d.lay, e.cylIn); e.build(24000, 0);
  const float err = matchEngine(e, 24000, d.kw, d.kwAt, d.nm, d.nmAt, d.nmTo);
  { std::lock_guard<std::mutex> l(s->guard); s->e.init(); for (int i = 0; i < P_COUNT; i++) s->e.P[i] = e.P[i]; for (int i = 0; i < MAXCYL; i++) s->e.cylIn[i] = e.cylIn[i]; s_build(s, 0); s_publish(s); }
  eaes_destroy(t); return err < 0 ? 0 : err;
}
int eaes_save_text(eaes_engine* s, char* out, int size) {
  int at = 0; char w[96]; auto put = [&](const char* c) { while (*c) { if (at < size - 1) out[at] = *c; at++; c++; } };
  put("# EAEngineSim engine\n"); std::lock_guard<std::mutex> l(s->guard); const Engine& e = s->e;
  for (int i = 1; i < P_COUNT; i++) if ((i < P_throttle && i != P_cellMm) || (i >= P_shiftDn && i != P_torqueMax && i != P_slipRpm)) { std::snprintf(w, sizeof w, "%s %.6g\n", P_NAMES[i], (double)e.P[i]); put(w); }
  for (int i = 0; i < (int)e.P[P_ncyl]; i++) { const CylIn& c = e.cylIn[i]; std::snprintf(w, sizeof w, "cyl %.6g %.6g %g %g\n", (double)c.bank, (double)c.fire, (double)c.line, (double)c.group); put(w); }
  if (size > 0) out[at < size ? at : size - 1] = 0; return at;
}

// within limits, whatever arrives. Infinities and not-a-numbers are told by their bits: fast maths does not see them.
static inline float s_ok(float v, float lo, float hi, float other = 0) { unsigned u; std::memcpy(&u, &v, 4); if ((u & 0x7f800000u) == 0x7f800000u) v = other; return v > lo ? (v < hi ? v : hi) : lo; }
void eaes_start(eaes_engine* s) { s->on = 1; }
void eaes_ignition(eaes_engine* s, int on) { if (!on) { s->on = 0; } else if (!s->on) s->on = 3; }
void eaes_starter(eaes_engine* s, int held) { s->held = held != 0; }
void eaes_start_running(eaes_engine* s, float rpm) { std::lock_guard<std::mutex> l(s->guard); s->on = 2; s->crank = 0; s->e.omega = rpm * 0.104719755f; s->e.running = 1; }
void eaes_stop(eaes_engine* s) { s->on = 0; }
void eaes_set_throttle(eaes_engine* s, float t) { s->throttle = s_ok(t, 0, 1); }
void eaes_set_rpm(eaes_engine* s, float rpm) { s->rpm = s_ok(rpm, 0, 30000); s->drive = 1; }
void eaes_set_load(eaes_engine* s, float nm, float j) { s->loadNm = s_ok(nm, -1e5f, 1e5f); s->loadJ = s_ok(j, 0, 1e4f); s->drive = 0; }
void eaes_set_mix(eaes_engine* s, int k, float v) { if (k >= 0 && k < EAES_SOURCES) s->mix[k] = v; }

// ---------------------------------------------------------------- the car around the engine
void eaes_input_init(eaes_input* i) { *i = eaes_input(); i->assist = 1; i->efficiency = 0.92f; i->air_temperature = 20; i->air_pressure = 1.013f; }
void eaes_update(eaes_engine* s, const eaes_input* i) {
  const int gear = i->gear < -1 ? -1 : i->gear > 12 ? 12 : i->gear; const float G = gear ? (gear < 0 ? -1.0f : 1.0f) * f_abs(s_ok(i->gear_ratio, -200, 200)) : 0, air = f_abs(s_ok(i->air_speed, -200, 200)), eff = s_ok(i->efficiency, 0, 1, 0.92f);
  const float v[13] = {s_ok(s_ok(i->wheel_speed, -2000, 2000) * G, -3000, 3000), s_ok(i->clutch, 0, 1), i->assist ? 1.0f : 0.0f, (float)gear, G, eff > 0.3f ? eff : 0.92f,
    0.3f * air * air, s_ok(i->air_temperature + 273.15f, 200, 345, 293), s_ok(i->air_pressure, 0.35f, 1.3f, 1.013f), s_ok(i->torque_cut, 0, 1), s_ok(i->rev_limit, 0, 30000), s_ok(i->torque_max, 0, 1e5f), s_ok(i->clutch_rpm, 0, 30000)};      // half of the wind's pressure reaches the intake
  for (int k = 0; k < 13; k++) s->in[k].store(v[k], std::memory_order_relaxed);
  s->throttle = s_ok(i->throttle, 0, 1); s->drive = 2;
}
void eaes_get_output(const eaes_engine* s, eaes_output* o) {
  const auto& t = s->st; o->rpm = t[0]; o->engine_torque = t[1]; o->power_kw = t[2]; o->boost_bar = t[3]; o->manifold_bar = t[4]; o->exhaust_temp_c = t[5]; o->flame = t[6]; o->redline = t[7]; o->idle = t[8];
  o->clutch_max = t[18]; o->clutch_speed = t[19]; o->engine_at_wheels = t[20]; o->engine_inertia = t[21];
  o->wheel_torque = t[9]; o->wheel_inertia = t[10]; o->clutch_lock = t[11]; o->fuel_g_s = t[12]; o->air_g_s = t[13]; o->shake_nm = t[14]; o->firing_hz = t[15]; o->knock = t[16]; o->running = s->si[0]; o->limiter = s->si[1]; o->shifting = s->si[2];
}

float eaes_step_wheels(eaes_output* o, float w, float other, float I, float dt) {
  const float J = o->engine_inertia, E = o->engine_at_wheels, most = o->clutch_max; if (I <= 0 || dt <= 0) return w;
  if (J <= 0 || most <= 0) return w + other * dt / I;
  if (o->clutch_lock > 0.5f) { w += (other + E) * dt / (I + J); o->clutch_speed = w; return w; }
  // Slipping. Suppose the clutch closes within this step: is it strong enough? If not it pushes as hard as it can.
  float s = o->clutch_speed, both = (I * w + J * s + (other + E) * dt) / (I + J), need = (both - w) * I / dt - other;
  if (need > most || need < -most) { need = need > 0 ? most : -most; w += (other + need) * dt / I; s += (E - need) * dt / J; } else w = s = both;
  o->clutch_speed = s; return w;
}

float eaes_wheel_torque(const eaes_output* o, float w, float I, float dt) {
  if (o->clutch_max <= 0) return 0; const float J = o->engine_inertia, E = o->engine_at_wheels; if (o->clutch_lock > 0.5f || dt <= 0 || I <= 0) return E;
  const float gap = o->clutch_speed - w, share = gap * w < 0 && E * gap > 0 ? I / (I + J) : 1, need = gap * I * J / (I + J) / dt + E * share; return f_clamp(need, -o->clutch_max, o->clutch_max);
}

// n output frames of the five raw channels (exhaust left and right, intake, mechanical, turbo or supercharger)
static void s_raw(eaes_engine* s, float* const ch[5], int n) {
  Engine& e = s->e; float* P = e.P; const int on = s->on;
  P[P_throttle] = s->throttle; P[P_ignition] = on ? 1.0f : 0.0f; P[P_load] = s->loadNm; P[P_loadJ] = s->loadJ;
  // the starter holds on until the engine has run by itself for a fifth of a second: let go at the first explosion, a cold one would stop again
  if (on == 1) { s->crank = e.running && e.omega * 9.5493f > P[P_idle] * 0.7f ? s->crank + n : 0; const int runs = s->crank > s->rate * 0.2f; P[P_starter] = runs ? 0.0f : 1.0f; if (runs) { s->crank = 0; s->on = 2; } }
  if (on != 1) P[P_starter] = s->held ? 1.0f : 0.0f;      // the key in the hand of the player
  if (on == 3 && e.running && e.omega * 9.5493f > P[P_idle] * 0.7f) s->on = 2; else if (on == 2 && !e.running && e.omega < 1) s->on = 3;
  const int drive = s->drive, follow = drive == 1 && on == 2; P[P_mode] = drive == 2 ? 4.0f : follow ? 3.0f : 0.0f; if (follow) P[P_holdRpm] = s->rpm;
  if (drive == 2) {
    static const int to[13] = {P_driveW, P_clutchPed, P_assist, P_gearNo, -1, -1, P_ram, P_ambT, P_ambP, P_torqueCut, P_revLimit, P_torqueMax, P_slipRpm};
    for (int k = 0; k < 13; k++) { const float v = s->in[k]; if (to[k] >= 0) P[to[k]] = v; else if (k == 4) s->ratio = v; else s->eff = v; }
  } else P[P_ram] = 0;
  auto run = [&](int k) { if (e.run(k) < 0 && s->on) { e.omega = P[P_idle] * 0.104719755f; e.running = 1; } };        // numbers out of range: start again from idle
  if (s->div == 1) { run(n); for (int i = 0; i < n; i++) { ch[0][i] = e.outEx[0][i]; ch[1][i] = e.outEx[1][i]; ch[2][i] = e.outIn[i]; ch[3][i] = e.outMe[i]; ch[4][i] = e.outBo[i]; } return; }
  // the simulation runs at a half or a third of the output rate: cubic interpolation in between
  const float* src[5] = {e.outEx[0], e.outEx[1], e.outIn, e.outMe, e.outBo}; const int nc = P[P_forced] > 0.5f ? 5 : 4; if (nc == 4) for (int i = 0; i < n; i++) ch[4][i] = 0; const int d = s->div; int have = 0, at = 0, i = 0;
  int need = (n - ((d - s->phase) % d) + d - 1) / d; if (need > 0) { run(need); have = need; }
  for (; i < n; i++) {
    if (s->phase == 0) { for (int c = 0; c < nc; c++) { float* h = s->hist[c]; h[0] = h[1]; h[1] = h[2]; h[2] = h[3]; h[3] = at < have ? src[c][at] : h[3]; } at++; }
    float t = (float)s->phase / d;
    for (int c = 0; c < nc; c++) { const float* h = s->hist[c]; float a = -0.5f * h[0] + 1.5f * h[1] - 1.5f * h[2] + 0.5f * h[3], b = h[0] - 2.5f * h[1] + 2 * h[2] - 0.5f * h[3], g = 0.5f * (h[2] - h[0]); ch[c][i] = ((a * t + b) * t + g) * t + h[1]; }
    s->phase = (s->phase + 1) % d;
  }
}
template <class F> static void s_process(eaes_engine* s, int frames, F put) {
  float b[5][256]; float* const ch[5] = {b[0], b[1], b[2], b[3], b[4]};
  if (!s->guard.try_lock()) { for (int i = 0; i < frames; i++) put(i, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f); return; }      // an engine is being swapped
  if (s->wantQuality != s->quality) s_build(s, 1);
  // more body below 240 Hz and a little less edge above 900, the more so the brighter the engine already is, a slow gain that knows how loud this engine can get (half of the real difference between idle and full throttle stays), and a peak follower
  const float mx[5] = {s->mix[0], s->mix[0], s->mix[1], s->mix[2], s->mix[3]}, up = 43.0f / s->rate, dn = 1.3f / s->rate, sk = f_min(5650.0f / s->rate, 1.0f), bk = f_min(1500.0f / s->rate, 1.0f), BODY = 1.25f, hk = 1 - f_exp(-TAU * 6500 / s->rate), rel = 1 - 5.0f / s->rate;
  const int kind = s->e.P[P_evKw] > 0 ? 3 : (int)(s->e.P[P_pipeKind] + 0.5f); const float loud = s->e.P[P_loud] * (kind == 0 && s->e.P[P_mufAbs] > 0.1f ? 0.78f : 1.0f), airA = kind == 1 ? 0.0f : 0.20f, airB = kind == 1 ? 0.15f : 0.45f;      // the open exhaust keeps its edge, that is what it is for
  const float top = f_min(0.94f, 0.64f * f_pow(f_max(loud, 0.1f), 0.6f));      // a louder exhaust needs room above the others
  for (int at = 0; at < frames;) {
    int n = frames - at < 240 ? frames - at : 240; s_raw(s, ch, n);
    for (int i = 0; i < n; i++) {
      float y[5], hi[5]; for (int c = 0; c < 5; c++) { float v = b[c][i] * mx[c]; s->lp[c] += (v - s->lp[c]) * sk; s->bs[c] += (v - s->bs[c]) * bk; hi[c] = v - s->lp[c]; s->hs[c] += (v + BODY * s->bs[c] + s->air * hi[c] - s->hs[c]) * hk; y[c] = s->hs[c]; }
      s->bright += (f_abs(hi[0] + hi[2] + hi[3]) - s->bright) * dn * 3; s->body += (f_abs(y[0] + y[2] + y[3] - s->air * (hi[0] + hi[2] + hi[3])) - s->body) * dn * 3;      // an engine that is all highs already needs the opposite
      float x = f_max(f_abs(y[0] + y[2] + y[3] + y[4]), f_abs(y[1] + y[2] + y[3] + y[4])) + 0.02f; s->level += (x - s->level) * (x > s->level ? up : dn);
      // a single crack several times louder than the rest would push everything else down: round it off, as an ear or a microphone does
      const float over = x / (s->level * 2.6f), o2 = over * over, o4 = o2 * o2, o8 = o4 * o4, round = o8 > 0.004f ? 1 / f_sqrt(f_sqrt(f_sqrt(1 + o8))) : 1, xr = x * round; s->peak = xr > s->peak ? xr : s->peak * rel;
      if (!(i & 15)) { s->air = -airA - airB * f_clamp((s->bright / (s->body + 1e-3f) - 0.4f) * 2.8f, 0, 1); s->best = f_max(s->best * (1 - 0.4f / s->rate), s->level); s->gain = 0.56f * loud / f_sqrt(s->level * s->best); }
      const int z = s->lateAt, o = s->lateAt = (z + 1) & 63; const float want = f_min(s->gain, top / s->peak); s->gainSum += (double)want - s->gains[z]; s->gains[z] = want; for (int c = 0; c < 5; c++) s->late[c][z] = y[c] * round;
      const float g = (float)(s->gainSum * (1.0 / 64)) * s->volume; put(at + i, s->late[0][o] * g, s->late[1][o] * g, s->late[2][o] * g, s->late[3][o] * g, s->late[4][o] * g);
      s->volume += ((s->on || s->held || s->e.omega > 3 ? 1.0f : 0.0f) - s->volume) * 0.002f;
    }
    at += n;
  }
  s_publish(s); s->guard.unlock();
}
static inline float s_soft(float x) { return x > 0.88f || x < -0.88f ? (x > 0 ? 1.0f : -1.0f) * (0.88f + 0.12f * f_tanh((f_abs(x) - 0.88f) * 8)) : x; }
void eaes_render(eaes_engine* s, float* out, int frames, int channels) {
  if (!out) s_process(s, frames, [](int, float, float, float, float, float) {});
  else if (channels < 2) s_process(s, frames, [=](int i, float l, float r, float q, float m, float t) { out[i] = s_soft(0.5f * (l + r) + q + m + t); });
  else s_process(s, frames, [=](int i, float l, float r, float q, float m, float t) { q += m + t; out[i * channels] = s_soft(l + q); out[i * channels + 1] = s_soft(r + q); for (int c = 2; c < channels; c++) out[i * channels + c] = 0; });
}
void eaes_render_stems(eaes_engine* s, float* const o[EAES_SOURCES], int frames) {
  float* const a = o[0], *const b = o[1], *const c = o[2], *const d = o[3];
  s_process(s, frames, [=](int i, float l, float r, float q, float m, float t) { if (a) a[i] = s_soft(0.5f * (l + r)); if (b) b[i] = s_soft(q); if (c) c[i] = s_soft(m); if (d) d[i] = s_soft(t); });
}

void eaes_get_state(const eaes_engine* s, eaes_state* o) {
  o->rpm = s->st[0]; o->torque_nm = s->st[1]; o->power_kw = s->st[2]; o->boost_bar = s->st[3]; o->manifold_bar = s->st[4]; o->exhaust_temp_c = s->st[5]; o->flame = s->st[6]; o->redline = s->st[7]; o->idle = s->st[8]; o->running = s->si[0]; o->limiter = s->si[1];
}
int eaes_set_param(eaes_engine* s, const char* n, float v) { int i = paramIndex(n); if (i < 0) return 0; std::lock_guard<std::mutex> l(s->guard); s->e.P[i] = v; s_build(s, 1); return 1; }
// 0 as the factory made it, 1 valves open, 2 modified. The same as pipeWork() in docs/js/designer.js
int eaes_set_exhaust(eaes_engine* s, int at) {
  if (at < 0 || at > 2) return 0; std::lock_guard<std::mutex> l(s->guard); float* P = s->e.P; static const int K[13] = {P_mufVol, P_mufAbs, P_mufType, P_cat, P_edge, P_pops, P_loud, P_fuelCut, P_tailDia, P_cross, P_priUneven, P_spread, P_exMode};
  for (int i = 0; i < 13; i++) if (s->pipeAt) P[K[i]] = s->pipeWas[i]; else s->pipeWas[i] = P[K[i]];
  const float can = 2 * f_sqrt(PI / 4 * P[P_bore] * P[P_bore] * P[P_stroke] * P[P_ncyl] / 1000 / 2000); const int oil = P[P_fuel] > 1.5f && P[P_fuel] < 2.5f; const float up = P[P_mufType] > 0.5f ? 1.7f : 1;
  if (at == 1) { P[P_mufVol] *= 0.45f; P[P_mufAbs] *= 0.4f; P[P_mufType] = 0; P[P_edge] *= 0.9f; P[P_pops] = oil ? 0 : f_max(P[P_pops], 0.55f); P[P_loud] = 1.75f * up; }
  // pipes of equal length, the two banks joined, a wider pipe and a small silencer that takes away the noise and leaves the notes
  if (at == 2) { P[P_mufVol] = f_max(can * 0.4f, 1); P[P_mufAbs] = 0.3f; P[P_mufType] = 0; P[P_priUneven] *= 0.25f; P[P_spread] *= 0.55f; if ((int)(P[P_exMode] + 0.5f) == 2) P[P_cross] = 2; P[P_tailDia] *= 1.08f; P[P_edge] *= 0.75f; P[P_pops] = oil ? 0 : f_max(f_min(P[P_pops], 0.55f), 0.45f); P[P_loud] = 1.6f * up; }
  P[P_pipeKind] = (float)at; s_build(s, 1); s->pipeAt = at; return 1;
}
float eaes_get_param(const eaes_engine* s, const char* n) { int i = paramIndex(n); return i < 0 ? 0.0f : s->e.P[i]; }
float eaes_measure_torque(eaes_engine* s, float rpm) {
  // a copy, so that the sound of the running engine is not disturbed
  eaes_engine* t = eaes_create(48000, EAES_MEDIUM); if (!t) return 0;
  for (int i = 0; i < P_COUNT; i++) t->e.P[i] = s->e.P[i]; for (int i = 0; i < MAXCYL; i++) t->e.cylIn[i] = s->e.cylIn[i];
  s_build(t, 0); const float tq = dynoPoint(t->e, rpm, 1); eaes_destroy(t); return tq;
}
#endif
