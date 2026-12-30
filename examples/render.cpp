// A small car driven by the engine, and the engine driven by the car: the complete loop a game needs.
// It renders a short drive to a WAV file: start, blips, full throttle through the gears, braking.
//   render                      lists the built-in cars
//   render <car-id> out.wav     or a .eaengine file instead of the id
//   render --bench              how many engines this computer can run at once
#include "eaenginesim.h"
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>

// Everything a game already has: mass, wheels, tyres, aerodynamics. Two driven wheels seen as one.
struct Car {
  float mass = 1400, wheelR = 0.33f, wheelJ = 2.6f, cda = 0.62f, cla = 0.4f, grip = 1.1f, drivenShare = 0.6f;     // cla: downforce area
  float speed = 0, wheel = 0, slip = 0, load = 1;                  // m/s, rad/s, m/s, share of the car's weight

  // One step of the car. engine is what the simulation answered; brake is 0..1; wind is a head wind in m/s.
  void step(float dt, eaes_output* engine, float brake, float wind) {
    const float air = speed + wind, q = 0.6f * air * std::fabs(air), g = 9.81f;
    load = 1 + q * cla / (mass * g);                               // downforce presses the tyres down...
    const float drag = q * cda + (speed > 0.1f ? 0.012f * mass * g : 0), hold = grip * mass * g * load * drivenShare;
    const int n = 32; const float h = dt / n;                      // tyres are stiff: small steps
    for (int i = 0; i < n; i++) {
      slip = wheel * wheelR - speed; const float ratio = slip / (std::fabs(speed) * 0.08f + 0.6f);
      const float push = hold * std::sin(1.45f * std::atan(1.6f * ratio)), stop = brake * 5200 * (wheel > 0 ? 1 : wheel < 0 ? -1 : 0);
      wheel = eaes_step_wheels(engine, wheel, -push * wheelR - stop * 0.4f, wheelJ, h); if (wheel < 0 && brake > 0) wheel = 0;
      speed += (push - drag - (speed > 0 ? brake * grip * mass * g * load * (1 - drivenShare) : 0)) / mass * h; if (speed < 0) speed = 0;      // ...and drag eats the power
    }
  }
};

static void wav(const char* path, const std::vector<float>& x, int rate) {
  FILE* f = fopen(path, "wb"); if (!f) { fprintf(stderr, "cannot write %s\n", path); return; }
  unsigned n = (unsigned)x.size() * 2, v[] = {36 + n}, fmt[] = {16, 0x00020001u, (unsigned)rate, (unsigned)rate * 4, 0x00100004u};
  fwrite("RIFF", 1, 4, f); fwrite(v, 4, 1, f); fwrite("WAVEfmt ", 1, 8, f); fwrite(fmt, 4, 5, f); fwrite("data", 1, 4, f); fwrite(&n, 4, 1, f);
  for (float s : x) { short q = (short)(s * 32767); fwrite(&q, 2, 1, f); } fclose(f);
}

static void bench() {
  static float out[2 * 512]; const char* cars[] = {"fiat-panda-1-2", "porsche-911-gt3-rs", "ferrari-812-superfast"};
  for (const char* id : cars) for (int q = 0; q < 3; q++) {
    eaes_engine* e = eaes_create(48000, q); eaes_load_car(e, id); eaes_start_running(e, 4000); eaes_set_rpm(e, 4000); eaes_set_throttle(e, 1);
    for (int i = 0; i < 100; i++) eaes_render(e, out, 512, 2);
    auto t = std::chrono::steady_clock::now(); for (int i = 0; i < 188; i++) eaes_render(e, out, 512, 2);
    double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t).count();
    printf("%-24s %-6s %5.1f engines per core\n", id, q == 0 ? "high" : q == 1 ? "medium" : "low", 188 * 512 / 48000.0 / s); eaes_destroy(e);
  }
}

int main(int argc, char** argv) {
  if (argc > 1 && !strcmp(argv[1], "--bench")) { bench(); return 0; }
  if (argc < 3) { for (int i = 0; i < eaes_car_count(); i++) printf("%-32s %s\n", eaes_car_id(i), eaes_car_name(i)); return 0; }
  const int rate = 48000, block = 800;                             // 60 frames a second
  eaes_engine* e = eaes_create((float)rate, EAES_HIGH);
  if (!eaes_load_car(e, argv[1])) {
    std::string t; if (FILE* f = fopen(argv[1], "rb")) { char b[4096]; size_t n; while ((n = fread(b, 1, sizeof b, f)) > 0) t.append(b, n); fclose(f); }
    if (!eaes_load_text(e, t.c_str())) { fprintf(stderr, "no car or engine file called %s\n", argv[1]); return 1; }
  }

  // the engine file also carries the mass and the gears of the car
  Car car; car.mass = eaes_get_param(e, "mass") + 80; car.cda = eaes_get_param(e, "cda"); car.wheelR = eaes_get_param(e, "wheelR");
  float ratio[9] = {0}; const char* names[] = {"g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8"}; const int gears = (int)eaes_get_param(e, "gears"); for (int i = 0; i < gears; i++) ratio[i + 1] = eaes_get_param(e, names[i]) * eaes_get_param(e, "finalG");

  eaes_input in; eaes_input_init(&in); eaes_output out; eaes_get_output(e, &out);
  std::vector<float> sound; float buf[2 * block]; float fuel = 0, best = 0, to100 = 0, to200 = 0, top = 0, topRpm = 0; int wait = 0;
  eaes_start(e);
  for (int f = 0; f < 60 * 30; f++) {
    const float t = f / 60.0f, go = t - 6.5f, dt = 1 / 60.0f; float brake = 0;
    in.throttle = (t > 3 && t < 3.35f) ? 0.7f : (t > 4.6f && t < 5) ? 1.0f : 0.0f;                    // two blips in neutral
    if (go > 0 && go < 17) {                                       // away: a driver who eases off when the wheels spin
      if (in.gear == 0) in.gear = 1;
      const float limit = 0.8f + 0.07f * car.speed; in.throttle = car.slip < limit ? 1 : std::fmax(0.12f, 1 - (car.slip - limit) / limit); if (wait > 0) wait--;
      if (out.rpm > out.redline * 0.975f && in.gear < gears && wait == 0 && out.clutch_lock > 0.5f) { in.gear++; wait = 20; }
    } else if (go >= 17) {
      brake = 0.55f; if (wait > 0) wait--; if (in.gear > 1 && out.rpm < out.redline * 0.55f && wait == 0) { in.gear--; wait = 16; } if (car.speed < 3) in.gear = 0;
    }
    in.gear_ratio = ratio[in.gear]; in.wheel_speed = car.wheel; in.air_speed = car.speed;
    eaes_update(e, &in);                                        // the car talks to the engine
    eaes_render(e, buf, block, 2);                              // (in a game the audio thread does this)
    eaes_get_output(e, &out);                                   // the engine answers
    car.step(dt, &out, brake, 0);   // and moves the car
    sound.insert(sound.end(), buf, buf + 2 * block); fuel += out.fuel_g_s * dt;
    if (out.power_kw > best) best = out.power_kw; if (out.rpm > topRpm) topRpm = out.rpm; if (car.speed > top) top = car.speed;
    if (!to100 && car.speed > 100 / 3.6f) to100 = go; if (!to200 && car.speed > 200 / 3.6f) to200 = go;
    if (argc > 3 && f % 6 == 0) printf("%6.2f  gear %d  %5.0f rpm  %4.0f km/h  wheel %5.0f  torque %5.0f Nm at the wheels %6.0f  inertia %5.2f  lock %.2f  slip %5.1f m/s  load %.2f  boost %.2f\n", t, in.gear, out.rpm, car.speed * 3.6f, car.wheel, out.engine_torque, out.wheel_torque, out.wheel_inertia, out.clutch_lock, car.slip, car.load, out.boost_bar);
  }
  wav(argv[2], sound, rate);
  printf("%s: %.0f s, up to %.0f rpm, %.0f kW, 0-100 km/h in %.1f s, 0-200 in %.1f s, %.0f km/h, %.0f g of fuel\n", argv[2], sound.size() / 2.0 / rate, topRpm, best, to100, to200, top * 3.6f, fuel);
  eaes_destroy(e); return 0;
}
