// Builds an engine from the numbers of a data sheet, checks it on the dyno and saves it as a .eaengine file.
// Do this once, on your computer or on a loading screen, and ship the text with the game.
#include "eaenginesim.h"
#include <cstdio>
#include <vector>

int main(int argc, char** argv) {
  eaes_spec s; eaes_spec_init(&s);
  s.layout = "i4"; s.bore_mm = 82.5f; s.stroke_mm = 92.8f; s.compression = 9.6f; s.redline_rpm = 6700;      // a well-known two-litre turbo
  s.aspiration = EAES_TURBO; s.exhaust = EAES_SPORT; s.place = EAES_FRONT;
  s.power_kw = 180; s.power_rpm = 5250; s.torque_nm = 370; s.torque_rpm = 1600; s.torque_rpm_to = 4300;

  eaes_engine* e = eaes_create(48000, EAES_HIGH);
  const float error = eaes_load_spec(e, &s); if (error < 0) { fprintf(stderr, "this engine cannot be built\n"); return 1; }
  printf("matched within %.1f%%\n   rpm    Nm    kW\n", error * 100);
  for (int rpm = 1500; rpm <= 6500; rpm += 500) { const float nm = eaes_measure_torque(e, (float)rpm); printf("%6d %5.0f %5.0f\n", rpm, nm, nm * rpm / 9549.3f); }

  std::vector<char> text(eaes_save_text(e, nullptr, 0) + 1); eaes_save_text(e, text.data(), (int)text.size());
  const char* path = argc > 1 ? argv[1] : "engine.eaengine"; if (FILE* f = fopen(path, "wb")) { fwrite(text.data(), 1, text.size() - 1, f); fclose(f); printf("written %s\n", path); }
  eaes_destroy(e); return 0;
}
