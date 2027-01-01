// Checks of the library. Returns the number of things that went wrong.
//   cmake -B build -DEAES_TESTS=ON && cmake --build build && build/eaes_test
// Compile this file without fast maths, or it cannot see numbers that are not numbers.
#include "eaenginesim.h"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <limits>
#include <string>
#include <thread>
#include <vector>

static int wrong = 0;
static std::string failed;
static void check(bool ok, const char* what) { if (!ok) { wrong++; failed += std::string("  - ") + what + "\n"; } printf("%s  %s\n", ok ? "ok   " : "WRONG", what); fflush(stdout); }

// key on without the starter: a still crank. Starter held too little: nothing. Held: it runs. Key off: it stops
static void keys() {
  bool ok = true;
  for (const char* id : {"volkswagen-golf-gti-mk1", "honda-cbr-600-rr", "audi-a4-1-9-tdi", "ford-mustang-1965"}) {
    eaes_engine* e = eaes_create(48000, EAES_MEDIUM); ok = ok && eaes_load_car(e, id) == 1; std::vector<float> b(480); eaes_state s; auto run = [&](float t) { for (int i = 0; i < (int)(t * 100); i++) eaes_render(e, b.data(), 480, 1); eaes_get_state(e, &s); };
    eaes_ignition(e, 1); run(1); ok = ok && !s.running && s.rpm < 5; eaes_starter(e, 1); run(0.15f); eaes_starter(e, 0); run(1.5f); ok = ok && !s.running;
    eaes_starter(e, 1); run(3); eaes_starter(e, 0); run(1); ok = ok && s.running && s.rpm > 300; eaes_ignition(e, 0); run(5); ok = ok && !s.running; eaes_destroy(e);
  }
  check(ok, "key, starter held and let go too soon");
}

// every car at every level: starts, idles, reaches the red line, never leaves -1..1
static void cars() {
  int bad = 0;
  for (int c = 0; c < eaes_car_count(); c++) {
    eaes_engine* e = eaes_create(48000, c % 3); std::vector<float> out(1024); bool fine = eaes_load_car(e, eaes_car_id(c)) == 1; eaes_state s;
    auto run = [&](float seconds) { for (int i = 0; i < seconds * 48000 / 512; i++) { eaes_render(e, out.data(), 512, 2); for (float x : out) fine = fine && std::isfinite(x) && std::fabs(x) <= 1.001f; } };
    eaes_start(e); run(3.5f); eaes_get_state(e, &s); fine = fine && s.running;      // old starters are slow and carburettors need a few turns
    eaes_set_throttle(e, 1); for (int k = 0; k < 60; k++) { eaes_set_rpm(e, s.idle + (s.redline - s.idle) * k / 59); run(0.02f); }
    eaes_get_state(e, &s); fine = fine && s.rpm > s.redline * 0.97f; eaes_set_quality(e, (c + 1) % 3); run(0.2f); eaes_stop(e); run(0.2f);
    if (!fine) { bad++; printf("       %s\n", eaes_car_id(c)); } eaes_destroy(e);
  }
  check(!bad, "every car starts, idles and revs");
}

// a car in the loop, at a given frame rate, with the answers arriving late as they do from an audio thread
struct Run { float to100, lowest, revs; };
static Run drive(const char* id, int fps, int block, int late, bool torqueOnly) {
  eaes_engine* e = eaes_create(48000, EAES_MEDIUM); eaes_load_car(e, id); eaes_start_running(e, 1500);
  const float mass = eaes_get_param(e, "mass") + 80, R = 0.33f, J = 2.6f, cda = eaes_get_param(e, "cda"), dt = 1.0f / fps; const char* names[] = {"g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8"}; const int gears = (int)eaes_get_param(e, "gears"); float ratio[9] = {0}; for (int i = 0; i < gears; i++) ratio[i + 1] = eaes_get_param(e, names[i]) * eaes_get_param(e, "finalG");
  float speed = 0, wheel = 0, slip = 0; int wait = 0; long done = 0; std::vector<float> buf(block * 2); std::vector<eaes_output> past; std::vector<long> when; Run r{0, 0, 0};
  eaes_input in; eaes_input_init(&in); eaes_output o; eaes_get_output(e, &o);
  for (int f = 0; f < fps * 20; f++) {
    const float t = f * dt - 1, limit = 0.8f + 0.07f * speed;
    if (t > 0) { if (!in.gear) in.gear = 1; in.throttle = slip < limit ? 1 : std::max(0.12f, 1 - (slip - limit) / limit); if (wait) wait--; if (o.rpm > o.redline * 0.965f && in.gear < gears && !wait && o.clutch_lock > 0.5f) { in.gear++; wait = fps / 3; } }
    in.gear_ratio = ratio[in.gear]; in.wheel_speed = wheel; in.air_speed = speed; eaes_update(e, &in);
    for (; done < (f + 1) * 48000L / fps; done += block) { eaes_render(e, buf.data(), block, 2); past.push_back(o); eaes_get_output(e, &past.back()); when.push_back(done + block); }
    int k = (int)past.size() - 1; while (k > 0 && when[k] > (f + 1) * 48000L / fps - late * 48) k--; o = past[k];
    const float fixed = eaes_wheel_torque(&o, wheel, J, dt), h = dt / 32;
    for (int i = 0; i < 32; i++) {
      slip = wheel * R - speed; const float push = 0.66f * mass * 9.81f * std::sin(1.45f * std::atan(1.6f * slip / (std::fabs(speed) * 0.08f + 0.6f)));
      wheel = torqueOnly ? wheel + (fixed - push * R) / J * h : eaes_step_wheels(&o, wheel, -push * R, J, h); speed = std::max(0.0f, speed + (push - 0.6f * cda * speed * speed) / mass * h);
    }
    if (!r.to100 && speed > 27.78f) r.to100 = t; if (r.to100 && t > r.to100 + 2.5f) break; r.lowest = std::min(r.lowest, wheel); r.revs = std::max(r.revs, o.rpm / o.redline);
  }
  eaes_destroy(e); return r;
}
static void loop() {
  for (const char* id : {"porsche-911-gt3-rs", "fiat-panda-1-2", "bugatti-chiron"}) {
    const Run best = drive(id, 240, 128, 0, false); printf("       %s: 0-100 km/h in %.2f s\n", id, best.to100); bool same = true;
    for (int fps : {120, 60, 30, 15}) for (int late : {0, 20, 40}) { const Run r = drive(id, fps, fps > 60 ? 256 : 512, late, false); if (r.to100 <= 0 || std::fabs(r.to100 - best.to100) > best.to100 * 0.08f || r.lowest < -2 || r.revs > 1.12f) { same = false; printf("       %d fps, %d ms late: %.2f s, lowest wheel speed %.1f, revs %.2f\n", fps, late, r.to100, r.lowest, r.revs); } }
    check(same, "same acceleration from 240 to 15 frames a second, with answers up to 40 ms late");
    const Run t = drive(id, 60, 512, 20, true); if (std::fabs(t.to100 - best.to100) >= best.to100 * 0.3f || t.to100 <= 0 || t.lowest <= -5) printf("       torque only: %.2f s, lowest wheel speed %.1f\n", t.to100, t.lowest); check(t.to100 > 0 && std::fabs(t.to100 - best.to100) < best.to100 * 0.3f && t.lowest > -5, "a physics engine that only takes a torque, at 60 frames a second");
  }
}

// changes of gear, launch limiter, skipped explosions
static void gearbox() {
  eaes_engine* e = eaes_create(48000, EAES_MEDIUM); eaes_load_car(e, "porsche-911-gt3-rs"); eaes_start_running(e, 6000); std::vector<float> buf(512); eaes_input in; eaes_input_init(&in); eaes_output o; const float J = 90;      // wheels as heavy as the car
  float w = 90, dt = 1 / 60.0f; auto go = [&](float seconds, float gas) { float open = 0, most = 0; for (int f = 0; f < seconds * 60; f++) { in.throttle = gas; in.wheel_speed = w; in.air_speed = w * 0.33f; eaes_update(e, &in); for (int k = 0; k < 800; k += 160) eaes_render(e, buf.data(), 160, 2); eaes_get_output(e, &o); w = eaes_step_wheels(&o, w, gas > 0 ? -900.0f : -2500.0f, J, dt); open = o.clutch_lock < 0.5f ? open + dt : 0; most = std::max(most, open); } return most; };
  in.gear = 2; in.gear_ratio = 8.6f; go(1, 1); in.gear = 3; in.gear_ratio = 6.2f; check(go(0.8f, 1) < 0.25f, "going up at full throttle the engine is back on the wheels in a quarter of a second");
  in.gear = 2; in.gear_ratio = 8.6f; check(go(0.8f, 0) < 0.25f && std::fabs(o.rpm - w * 8.6f * 9.549f) < 300, "going down under braking it blips and holds on");
  in.clutch = 1; in.gear = 1; in.gear_ratio = 13; w = 0; in.rev_limit = 5000; go(1.5f, 1); float lo = 1e9f, hi = 0; for (int i = 0; i < 30; i++) { go(0.02f, 1); lo = std::min(lo, o.rpm); hi = std::max(hi, o.rpm); } check(lo > 4300 && hi < 5500, "a lower rev limit holds the engine there"); in.rev_limit = 0; in.clutch = 0;
  w = 60; in.gear = 2; in.gear_ratio = 8.6f; go(0.8f, 1); const float full = o.engine_torque; in.torque_cut = 0.6f; w = 60; go(0.4f, 1); check(full > 250 && o.engine_torque < full * 0.75f, "skipping explosions takes torque away"); eaes_destroy(e);
}

static void nonsense() {
  const float inf = std::numeric_limits<float>::infinity(), odd[] = {std::nanf(""), inf, -inf, 1e30f, -1e30f, 0, -500, 3000};
  eaes_engine* e = eaes_create(48000, EAES_HIGH); eaes_load_car(e, "bugatti-chiron"); eaes_start_running(e, 2000); std::vector<float> out(1024); bool fine = true;
  for (int i = 0; i < 600; i++) {
    const float a = odd[i % 8], b = odd[(i / 8) % 8]; eaes_input in; eaes_input_init(&in); in.throttle = a; in.clutch = b; in.gear = i % 9 - 1; in.gear_ratio = i % 3 ? 6 : a; in.wheel_speed = b; in.air_speed = b; in.air_temperature = a; in.air_pressure = b; in.efficiency = a;
    eaes_update(e, &in); eaes_render(e, out.data(), 512, 2); for (float x : out) fine = fine && std::isfinite(x) && std::fabs(x) <= 1.001f; eaes_output o; eaes_get_output(e, &o); fine = fine && std::isfinite(o.wheel_torque + o.wheel_inertia + o.rpm + o.clutch_max + o.clutch_speed);
  }
  eaes_destroy(e); check(fine, "infinities and not-a-numbers from the game do no harm");
}

static void boost() {
  // the channel of turbo and supercharger: nothing on an engine that breathes by itself. A supercharger whines at work; a turbo stays well
  // below the engine while it pushes, and is heard when the foot comes off the pedal and the valve lets the pressure go
  const char* id[] = {"ferrari-812-superfast", "bmw-330i", "bmw-320d", "dodge-challenger-hellcat", "nissan-skyline-gt-r-r34", "bmw-2002-turbo"}; float work[6], lift[6];
  for (int k = 0; k < 6; k++) {
    eaes_engine* e = eaes_create(48000, EAES_HIGH); eaes_load_car(e, id[k]); eaes_start_running(e, 3500); eaes_set_throttle(e, 1); eaes_set_rpm(e, 3500); std::vector<float> s(480 * EAES_SOURCES); float* o[EAES_SOURCES]; for (int i = 0; i < EAES_SOURCES; i++) o[i] = &s[480 * i];
    auto hear = [&](int from, int to) { double a = 0, b = 0; for (int i = 0; i < to; i++) { eaes_render_stems(e, o, 480); if (i >= from) for (int j = 0; j < 480; j++) { const float x = o[0][j] + o[1][j] + o[2][j]; a += x * x; b += o[EAES_BOOST][j] * o[EAES_BOOST][j]; } } return (float)std::sqrt(b / a); };
    work[k] = hear(200, 300); eaes_set_throttle(e, 0); lift[k] = hear(4, 30); eaes_destroy(e);
  }
  printf("       boost against engine, at work and lifting off: %.3f %.3f without, %.3f %.3f petrol turbo, %.3f %.3f diesel turbo, %.3f %.3f supercharger\n", work[0], lift[0], work[1], lift[1], work[2], lift[2], work[3], lift[3]);
  check(work[0] == 0 && lift[0] == 0, "an engine that breathes by itself has no turbo to hear"); check(work[3] > 0.05f && work[3] < 0.7f, "a supercharger is heard at work");
  check(work[1] > 0.005f && work[1] < 0.15f && lift[1] > 0.12f && lift[1] > 4 * work[1], "a turbo stays under the engine and is heard at the valve"); check(work[2] > 0.002f && work[2] < 0.1f && lift[2] < 0.25f, "the turbo of a diesel never covers the diesel");
  check(lift[3] < 0.5f * work[3], "the whine of a supercharger falls when the bypass opens"); check(lift[4] > 0.05f && lift[5] > 0.05f, "one throttle for each cylinder has a valve too, and an old turbo without a valve flutters");
}

static void limiter() {
  // On the limiter nothing may stand out above 5 kHz that is not there at full throttle just below it: plates that shut in front of open trumpets used to
  // buzz, turbos used to hiss, and peaks that came too fast lost their top. Louder by 3 dB at most.
  const char* id[] = {"bmw-z3-m-coupe", "mclaren-f1", "ferrari-f50", "bmw-118i", "peugeot-205-gti", "ford-gt-2005", "bmw-320d"}; bool fine = true; printf("       above 5 kHz, limiter against full throttle:");
  for (const char* c : id) {
    eaes_engine* e = eaes_create(48000, EAES_HIGH); eaes_load_car(e, c); eaes_state st; eaes_start_running(e, 3000); eaes_get_state(e, &st); const float red = eaes_get_param(e, "redline"); std::vector<float> b(480); float lp[4] = {0, 0, 0, 0};
    auto high = [&](int from, int to) { double sum = 0; for (int i = 0; i < to; i++) { eaes_render(e, b.data(), 480, 1); for (float x : b) { for (float& l : lp) { l += (x - l) * 0.48f; x -= l; } if (i >= from) sum += x * x; } } return std::sqrt(sum / ((to - from) * 480)); };
    eaes_set_throttle(e, 1); eaes_set_rpm(e, red * 0.97f); const double full = high(200, 300); eaes_set_load(e, 0, 0); const double cut = high(120, 260); eaes_get_state(e, &st); const double dB = 20 * std::log10(cut / full);
    printf(" %s %.1f", c, dB); if (!(dB < 3) || st.rpm < red * 0.9f) fine = false; eaes_destroy(e);
  }
  for (const char* c : {"dodge-challenger-hellcat", "mini-cooper-s-r53", "caterham-seven-620r"}) {      // nor may the whine of a supercharger stand out there
    eaes_engine* e = eaes_create(48000, EAES_HIGH); eaes_load_car(e, c); eaes_start_running(e, 3000); eaes_set_throttle(e, 1); std::vector<float> s(480 * EAES_SOURCES); float* o[EAES_SOURCES]; for (int i = 0; i < EAES_SOURCES; i++) o[i] = &s[480 * i]; double a = 0, b = 0;
    for (int i = 0; i < 400; i++) { eaes_render_stems(e, o, 480); if (i > 200) for (int j = 0; j < 480; j++) { const float x = o[0][j] + o[1][j] + o[2][j]; a += x * x; b += o[EAES_BOOST][j] * o[EAES_BOOST][j]; } } if (!(std::sqrt(b / a) < 0.25)) fine = false; eaes_destroy(e);
  }
  printf(" dB\n"); check(fine, "the limiter does not buzz, hiss or tick");
}

static void specs() {
  eaes_engine* e = eaes_create(48000, EAES_HIGH); eaes_spec q; eaes_spec_init(&q);
  q.layout = "v8f"; q.bore_mm = 94; q.stroke_mm = 81; q.compression = 12.5f; q.redline_rpm = 9000; q.power_kw = 419; q.power_rpm = 9000; q.torque_nm = 540; q.torque_rpm = 6000; q.place = EAES_MID;
  const float err = eaes_load_spec(e, &q), p = eaes_measure_torque(e, 9000) * 9000 / 9549.3f; printf("       a 4.5 V8 from its data sheet: %.0f kW of 419, error %.1f%%\n", p, err * 100); check(err >= 0 && err < 0.03f && std::fabs(p / 419 - 1) < 0.04f, "an engine from its data sheet");
  std::string text(eaes_save_text(e, nullptr, 0) + 1, 0); eaes_save_text(e, &text[0], (int)text.size()); eaes_engine* f = eaes_create(48000, EAES_HIGH); check(eaes_load_text(f, text.c_str()) && std::fabs(eaes_measure_torque(f, 6000) / eaes_measure_torque(e, 6000) - 1) < 0.015f, "saved as text and loaded again"); eaes_destroy(f);
  q.layout = "nothing"; check(eaes_load_spec(e, &q) == -1, "an unknown layout is refused"); check(!eaes_load_text(e, "hello\n") && !eaes_load_text(e, ""), "rubbish is refused"); eaes_destroy(e);
}

static void threads() {
  eaes_engine* e = eaes_create(44100, EAES_MEDIUM); eaes_load_car(e, "ferrari-458-italia"); eaes_start_running(e, 3000); std::atomic<bool> go{true}, fine{true};
  std::thread audio([&] { std::vector<float> b(512), s(256 * EAES_SOURCES); float* stems[EAES_SOURCES]; for (int i = 0; i < EAES_SOURCES; i++) stems[i] = &s[256 * i]; while (go) { eaes_render(e, b.data(), 256, 2); eaes_render_stems(e, stems, 256); for (float v : b) if (!std::isfinite(v)) fine = false; } });
  for (int i = 0; i < 300; i++) {
    eaes_input in; eaes_input_init(&in); in.throttle = (i % 7) / 6.0f; in.gear = i / 30 % 6; in.gear_ratio = 6; in.wheel_speed = 50 + i % 60; in.air_speed = 20; eaes_update(e, &in); eaes_output o; eaes_get_output(e, &o); if (!std::isfinite(o.wheel_torque)) fine = false;
    if (i % 60 == 0) eaes_load_car(e, eaes_car_id(i % eaes_car_count())); if (i % 25 == 0) eaes_set_quality(e, i % 3); std::this_thread::sleep_for(std::chrono::milliseconds(3));
  }
  go = false; audio.join(); eaes_destroy(e); check(fine, "game and audio on two threads");
}

int main(int n, char** a) { if (n > 1 && std::string(a[1]) == "boost") { boost(); limiter(); return wrong; } keys(); cars(); loop(); gearbox(); nonsense(); boost(); limiter(); specs(); threads(); if (wrong) printf("%d things went wrong\n%s", wrong, failed.c_str()); else printf("all good\n"); return wrong; }
