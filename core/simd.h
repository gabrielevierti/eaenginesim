// A few vector helpers on top of the compiler's own vector types (clang, gcc).
// With other compilers the same code runs one value at a time.
#pragma once
#if !defined(EAES_SCALAR) && (defined(__clang__) || (defined(__GNUC__) && __GNUC__ >= 12))
  #if defined(__AVX2__) || defined(__AVX__)
    #define VW 8
  #else
    #define VW 4
  #endif
  typedef float vf __attribute__((vector_size(VW * 4)));
  typedef int vi __attribute__((vector_size(VW * 4)));
  static inline vf v_load(const float* p) { vf v; __builtin_memcpy(&v, p, sizeof v); return v; }
  static inline void v_store(float* p, vf v) { __builtin_memcpy(p, &v, sizeof v); }
  static inline vf v_set(float x) { return x - (vf){}; }
  static inline vf v_min(vf a, vf b) { return a < b ? a : b; }
  static inline vf v_max(vf a, vf b) { return a > b ? a : b; }
  static inline vf v_if_pos(vf q, vf x) { return (vf)((vi)x & (vi)(q > v_set(0.0f))); }     // x where q > 0, else 0
  #if defined(__wasm_simd128__)
    static inline vf v_sqrt(vf a) { return (vf)__builtin_wasm_sqrt_f32x4(a); }
  #elif defined(__ARM_NEON)
    #include <arm_neon.h>
    static inline vf v_sqrt(vf a) { return (vf)vsqrtq_f32((float32x4_t)a); }
  #elif VW == 8
    #include <immintrin.h>
    static inline vf v_sqrt(vf a) { return (vf)_mm256_sqrt_ps((__m256)a); }
  #elif defined(__SSE__)
    #include <xmmintrin.h>
    static inline vf v_sqrt(vf a) { return (vf)_mm_sqrt_ps((__m128)a); }
  #else
    static inline vf v_sqrt(vf a) { for (int i = 0; i < VW; i++) a[i] = __builtin_sqrtf(a[i]); return a; }
  #endif
  #if VW == 8
    static inline vf v_shift(vf prev, vf cur) { return __builtin_shufflevector(prev, cur, 7, 8, 9, 10, 11, 12, 13, 14); }
  #else
    static inline vf v_shift(vf prev, vf cur) { return __builtin_shufflevector(prev, cur, 3, 4, 5, 6); }   // each lane sees its left neighbour
  #endif
#else
  #include <math.h>
  #define VW 1
  typedef float vf;
  static inline vf v_load(const float* p) { return *p; }
  static inline void v_store(float* p, vf v) { *p = v; }
  static inline vf v_set(float x) { return x; }
  static inline vf v_min(vf a, vf b) { return a < b ? a : b; }
  static inline vf v_max(vf a, vf b) { return a > b ? a : b; }
  static inline vf v_if_pos(vf q, vf x) { return q > 0 ? x : 0.0f; }
  static inline vf v_sqrt(vf a) { return sqrtf(a); }
  static inline vf v_shift(vf prev, vf) { return prev; }
#endif
