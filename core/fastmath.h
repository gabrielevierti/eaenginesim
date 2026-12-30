// Small, dependency-free math helpers.
// The core is compiled for wasm32 without a C library, so everything it needs lives here.
#pragma once
#include <stdint.h>

static inline float f_min(float a, float b) { return a < b ? a : b; }
static inline float f_max(float a, float b) { return a > b ? a : b; }
static inline float f_clamp(float x, float a, float b) { return x < a ? a : (x > b ? b : x); }
static inline float f_abs(float x) { return x < 0 ? -x : x; }
#if defined(__clang__) || defined(__GNUC__)
#if defined(_MSC_VER) && !defined(__clang__)
#include <math.h>
static inline float f_sqrt(float x) { return sqrtf(x); }
#else
static inline float f_sqrt(float x) { return __builtin_sqrtf(x); }
#endif
#else
#include <math.h>
static inline float f_sqrt(float x) { return sqrtf(x); }
#endif
static inline float f_lerp(float a, float b, float t) { return a + (b - a) * t; }
static inline float f_step(float a, float b, float x) {   // smoothstep
    float t = f_clamp((x - a) / (b - a), 0.0f, 1.0f);
    return t * t * (3.0f - 2.0f * t);
}

union f_bits { float f; int32_t i; };

// log2, relative error about 1e-5
static inline float f_log2(float x) {
    f_bits v; v.f = x;
    int e = ((v.i >> 23) & 255) - 127;
    v.i = (v.i & 0x007fffff) | 0x3f800000;
    float m = v.f;
    if (m > 1.41421356f) { m *= 0.5f; e += 1; }
    float t = (m - 1.0f) / (m + 1.0f), t2 = t * t;
    float l = t * (2.88539129f + t2 * (0.96179669f + t2 * (0.57707802f + t2 * 0.41219859f)));
    return l + (float)e;
}
// 2^x, relative error about 1e-6
static inline float f_exp2(float x) {
    if (x < -126.0f) return 0.0f;
    if (x > 127.0f) x = 127.0f;
    int i = (int)(x < 0 ? x - 0.5f : x + 0.5f);
    float r = (x - (float)i) * 0.69314718f;
    float p = 1.0f + r * (1.0f + r * (0.5f + r * (0.16666667f + r * (0.041666667f + r * 0.0083333333f))));
    f_bits v; v.i = (i + 127) << 23;
    return p * v.f;
}
static inline float f_exp(float x) { return f_exp2(x * 1.44269504f); }
static inline float f_log(float x) { return f_log2(x) * 0.69314718f; }
static inline float f_pow(float x, float y) { return x <= 0 ? 0.0f : f_exp2(y * f_log2(x)); }

static inline double d_sin(double x) {
    const double tau = 6.283185307179586;
    x -= tau * (double)(long long)(x / tau);
    if (x > 3.141592653589793) x -= tau;
    if (x < -3.141592653589793) x += tau;
    if (x > 1.5707963267948966) x = 3.141592653589793 - x;
    if (x < -1.5707963267948966) x = -3.141592653589793 - x;
    double x2 = x * x;
    return x * (1 - x2 / 6 * (1 - x2 / 20 * (1 - x2 / 42 * (1 - x2 / 72 * (1 - x2 / 110 * (1 - x2 / 156))))));
}
static inline float f_sin(float x) { return (float)d_sin(x); }
static inline float f_cos(float x) { return (float)d_sin((double)x + 1.5707963267948966); }
// sine for an angle in 0..2 pi, good enough for tones
static inline float f_sinq(float x) {
    x -= 3.14159265f; float a = x < 0 ? -x : x, y = 1.27323954f * x - 0.405284735f * x * a, b = y < 0 ? -y : y;
    return -(0.225f * (y * b - y) + y);
}
static inline float f_tanh(float x) {
    if (x > 9) return 1; if (x < -9) return -1;
    float e = f_exp(2 * x); return (e - 1) / (e + 1);
}

// xorshift noise
struct Rng {
    uint32_t s;
    inline uint32_t next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
    inline float uni() { return (float)(next() >> 8) * (1.0f / 16777216.0f); }
    inline float bi() { return uni() * 2.0f - 1.0f; }
    inline float gauss() { return (uni() + uni() + uni() + uni() - 2.0f) * 1.7320508f; }  // sigma ~ 1
};
