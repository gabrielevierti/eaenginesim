// EAEngineSim: real-time four-stroke engine simulation.
// One audio sample = one simulation step. Nothing here plays a recording: the sound is the
// pressure that leaves the pipes.
//
//   cylinders   single-zone thermodynamics with temperature-dependent heat capacity
//   valves      compressible orifice flow, solved together with the wave arriving in the pipe
//   pipes       1D compressible Euler equations, finite volumes, MUSCL-Hancock + HLL
//   volumes     plenum, airbox, collectors and silencers as filling-and-emptying volumes
//   burn        Wiebe heat release, Livengood-Wu knock integral, ignition delay for diesel
//   boost       turbocharger with shaft inertia and surge, roots, centrifugal
//
// Copyright (c) 2026 Gabriele Vierti. MIT licence.
#include "eaenginesim.h"
#include "fastmath.h"
#include "params.h"
#include "simd.h"

#ifndef EAES_VISUALS
#define EAES_VISUALS 0      // 1 keeps the data that the web page draws (pressure waves, one full cycle)
#endif

static const float PI = 3.14159265f;
static const float TAU = 6.28318531f;
static const float R = 287.0f;          // J/kg/K, used for every gas
static const float CV0 = 678.0f;        // cylinder gas: cv(T) = CV0 + CVB*T
static const float CVB = 0.15f;

enum {
#define X(n, d) P_##n,
  EAES_PARAMS
#undef X
  P_COUNT
};
static const char* const P_NAMES[P_COUNT] = {
#define X(n, d) #n,
  EAES_PARAMS
#undef X
};
static const float CLUNK = 2.1f, STARTER = 0.12f, CHICKA = 1.1f, WHIRR = 1.15f, TURN = 1.25f, PUMP = 0.018f;      // how loud against the loudest this engine can be
static const float P_DEF[P_COUNT] = {
#define X(n, d) (float)(d),
  EAES_PARAMS
#undef X
};
#define PV(n) P[P_##n]

#define TELEMETRY \
  X(rpm) X(theta) X(torque) X(power) X(map) X(boost) X(lambda) X(adv) X(ca50) X(retard) X(knock) X(pmax) \
  X(imep) X(bmep) X(fmep) X(ve) X(egt) X(air) X(fuelFlow) X(bsfc) X(residual) X(turboRpm) X(wastegate) \
  X(speed) X(gear) X(running) X(cut) X(pop) X(collP) X(collT) X(misfire) X(cycles) X(thr) X(tInst) X(clutch) X(ampEx) X(ampIn) X(ampMe) X(clutchTq) X(clutchMax) X(lock) X(shake) X(shifting)
enum {
#define X(n) T_##n,
  TELEMETRY
#undef X
  T_COUNT
};
static const char* const T_NAMES[T_COUNT] = {
#define X(n) #n,
  TELEMETRY
#undef X
};
#define TV(n) T_[T_##n]

// ---------------------------------------------------------------- limits
enum { MAXCYL = 16, MAXPIPE = 72, MAXCELL = 2048, MAXRES = 40, MAXN = 512, TAB = 1440 };

struct CylIn { float bank, fire, line, group; };       // written by the host

// ---------------------------------------------------------------- volumes
struct Res {
  float V, m, E, g;      // g = gamma
  float p, T;
  float dm, dE;
  int fixed, junc;       // fixed: the atmosphere; junc: a point where pipes meet, without volume of its own
  float jn, jd, jm, jh;
  inline void prim() { if (!fixed && !junc) { p = (g - 1) * E / V; T = p * V / (m * R); } }
  void set(float V_, float p_, float T_, float g_) { V = V_; g = g_; p = p_; T = T_; m = p * V / (R * T); E = p * V / (g - 1); dm = dE = 0; fixed = junc = 0; }
};

// ---------------------------------------------------------------- pipes
enum { BC_RES, BC_CYLIN, BC_CYLEX };
struct End {
  int kind, idx;         // reservoir or cylinder
  float cda;             // effective opening towards the reservoir
  float throttled;       // 1 when the opening follows the throttle (individual throttle bodies)
  int radiates;          // open to the outside: makes sound
  float lp, lpk;         // radiation filter
  float t1, t2;          // what is left of the note after the trumpet in front of a throttle plate
  float lp0, lp1;        // at a junction: speed at zero pressure, and speed per pascal
  float q, qPrev, qSlow; // volume flow leaving the mouth, and its average
  float A;
  float Fm, Fp, Fe, mdot, v, pb;
};
struct Pipe {
  int off, n;
  float dx, L, g, cp, Tw, T0, d0, d1, fric, absorb, lin, htc;      // absorb: damps high notes; lin: a resistance that does not depend on loudness
  End e[2];
  int type, owner;       // 0 runner, 1 primary, 2 secondary, 3 collector, 4 mid, 5 tail, 6 intake duct, 7 crossover, 8 silencer neck
};
// ---------------------------------------------------------------- cylinders
struct Cyl {
  float ma, mf, mb, U, V, p, T;
  float mdIn, mdEx;                 // into the cylinder / out of the cylinder
  float dmIn, dUin;                 // accumulators
  float bufM, bufB, bufF;           // exhaust gas pushed back into the runner
  float prevB;
  int fired, burning, armed; float sp, dur, mfb, mab, xb, beta, dur2, clack;
  float ki, pIvc, TIvc; int knocked;
  float pk, w, wCyc, airCyc, fuelCyc, residual, egtM, egtE, ca50, burnAdj, heat;
  int inPipe, exPipe; float offs, odd; int line;
  float delay; int spark; float injM;
  float liftIn, liftEx;
};
enum { SC_P, SC_VOL, SC_LI, SC_LE, SC_PIN, SC_PEX, SC_MIN, SC_MEX, SC_T, SC_XB, SC_N };
enum { SNB = 120, SNC = 1400 };
// mechanical noise resonators
// a shelf: lifts everything above fc by some decibels
struct Shelf {
  float b0, b1, b2, a1, a2, z1, z2;
  void set(float fc, float dB, float sr) {
    float A = f_exp2(dB / 40 * 3.3219281f), w = TAU * f_min(fc, sr * 0.42f) / sr, c = f_sin(w + PI * 0.5f), al = f_sin(w) * 0.5f / 0.8f, q = 2 * f_sqrt(A) * al, a0 = (A + 1) - (A - 1) * c + q;
    b0 = A * ((A + 1) + (A - 1) * c + q) / a0; b1 = -2 * A * ((A - 1) + (A + 1) * c) / a0; b2 = A * ((A + 1) + (A - 1) * c - q) / a0; a1 = 2 * ((A - 1) - (A + 1) * c) / a0; a2 = ((A + 1) - (A - 1) * c - q) / a0; z1 = z2 = 0;
  }
  inline float run(float x) { float y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; return y; }
};
struct Bp { float b0, a1, a2, z1, z2;
  void set(float f, float q, float sr) {
    if (f > 0.42f * sr) { b0 = a1 = a2 = 0; return; }          // above what this rate can hold: silent (it would be unstable)
    float w = TAU * f / sr, al = f_sin(w) / (2 * q), a0 = 1 + al; b0 = al / a0; a1 = -2 * f_cos(w) / a0; a2 = (1 - al) / a0; }
  inline float run(float x) { float y = b0 * x + z1; z1 = -a1 * y + z2; z2 = -b0 * x - a2 * y; return y; } };
// How the bang that is passing right now differs from the others: a little louder or softer, a little early or late.
struct Grain { float g0, g1, d0, d1, t, g, d;
  void next(float gain, float late) { g0 = g; d0 = d; g1 = gain; d1 = late; t = 0; }
  inline void run(float step) { if (t < 1) { t += step; if (t > 1) t = 1; const float k = t * t * (3 - 2 * t); g = g0 + (g1 - g0) * k; d = d0 + (d1 - d0) * k; } }
};
// ---------------------------------------------------------------- helpers
static inline float cylT(float e) { return (-CV0 + f_sqrt(CV0 * CV0 + 2 * CVB * e)) / CVB; }
static inline float cylE(float T) { return T * (CV0 + 0.5f * CVB * T); }

// Mass flow between two volumes through an opening (positive a -> b)
static inline float orifice(float cda, float pa, float Ta, float pb, float Tb, float g) {
  float s = 1; if (pb > pa) { float t = pa; pa = pb; pb = t; Ta = Tb; s = -1; }
  float r = f_max(pb / pa, 0.53f), dp = pa * (1 - r);
  float m = cda * f_sqrt(2 * pa / (R * Ta) * r) * dp / f_sqrt(dp + 40.0f);
  (void)g; return s * m;
}
// fast-math removes ordinary NaN checks, so look at the exponent bits
static inline int broken(float x) { f_bits v; v.f = x; return ((v.i >> 23) & 255) == 255; }
static inline float tabAt(const float* t, float a) { float x = a * (TAB / 720.0f); int i = (int)x; float f = x - i; return t[i] + (t[i + 1] - t[i]) * f; }
// Compressor head against flow: rises from surge, stays flat, then falls towards choke.
static float compressorPsi(float phi, float surge) {
  // stall branch below 0.08: only with the throttle shut, where the flutter belongs. A turbo that fits its engine never surges at full load.
  float hi = 0.69f - 0.1f * f_clamp(phi, 0, 0.2f);
  if (phi > 0.2f) { float y = f_min(phi, 0.6f) / 0.1f - 1; hi = 0.67f - 0.17f * (2 - (1 + 1.5f * y - 0.5f * y * y * y)); }
  if (surge <= 0 || phi >= 0.08f) return hi + (phi < 0 ? -4 * phi : 0);
  float y = phi / 0.04f - 1, lo = phi < 0 ? 0.34f + 8 * phi * phi : 0.34f + 0.165f * (1 + 1.5f * y - 0.5f * y * y * y);
  return hi + (lo - hi) * surge;
}

static inline float wrap(float x) { while (x >= TAU) x -= TAU; return x; }

// a two-pole filter whose pitch can move at every sample
struct Svf { float a, b; inline float bp(float x, float w, float d) { b += w * a; a += w * (x - b - d * a); return a; } inline float lp(float x, float w, float d) { bp(x, w, d); return b; } };

// How uneven the bangs of an ordinary engine are, and how its silencer lets them through. Set by comparing with recordings of a
// real four: the notes between the firing notes stand 15 to 20 dB below them there, and only 40 to 50 in a perfect engine.
#ifndef EX_A
#define EX_A 7.0f       // open exhaust: how steep the front of a beat is
#define EX_B 0.5f       // how much of the boom it loses
#define EX_C 0.9f      // how much rasp
#define EX_D 0.5f       // modified exhaust: how much the pipe is excited by the beat
#define EX_E 1.4f       // the two notes of its body
#define EX_G 0.4f
#define EX_H 0.45f
#define EX_P 520
#define EX_Q 950
#define EX_R 2000.0f
#define EX_S 1100
#define EX_F 1.2f
#endif
#ifndef GR_A
#define GR_A 0.34f      // loudness, always the same for each cylinder
#define GR_B 0.13f      // loudness, new at every bang
#define GR_C 0.24f      // milliseconds early or late, always the same for each cylinder
#define GR_D 0.09f      // milliseconds, new at every bang
#define GR_M 0.9f       // the part around 1.7 kHz
#define GR_H 1700
#define GR_N 1.6f       // hiss of the jet at the mouth
#define GR_S 1.0f       // what a real silencer lets through and plain chambers would swallow
#define GR_O 0.4f       // the same for a straight-through one, which swallows less to begin with
#define GR_F 500        // ...softened above this many hertz
#define GR_P 0.8f       // the bark in the middle
#define GR_T 0.7f       // its rush of gas
#define GR_E 1.0f       // engine noise
#endif
#ifndef TB_AIR
#define TB_AIR 1.25f    // the breath of a turbo at work
#endif
static const float ODD[16] = {0.35f, -0.9f, 0.75f, -0.3f, -0.65f, 0.95f, -0.1f, 0.6f, -0.8f, 0.2f, 0.85f, -0.5f, -0.2f, 0.7f, -1.0f, 0.45f};
struct Engine {
float P[P_COUNT];
float T_[T_COUNT];
CylIn cylIn[MAXCYL];
Res res[MAXRES];
int nres;
Pipe pipe[MAXPIPE];
int nj, nje, jRes[MAXRES], jeP[2 * MAXPIPE], jeS[2 * MAXPIPE];      // junctions and the pipe ends they join
int npipe, ncell, cellSplit, pipeSplit, order[MAXPIPE];
// one value per cell, all pipes in a row: intake pipes first, exhaust pipes after cellSplit
alignas(64) float rho[MAXCELL], vel[MAXCELL], prs[MAXCELL];
alignas(64) float inner[MAXCELL], hx[MAXCELL], kx[MAXCELL], fricC[MAXCELL], heatC[MAXCELL], wallC[MAXCELL], areaF[MAXCELL];
alignas(64) float F0[MAXCELL], F1[MAXCELL], F2[MAXCELL];

Cyl cyl[MAXCYL];
int ncyl;

float tabV[TAB + 2], tabIn[2][TAB + 2], tabEx[2][TAB + 2], tabLi[2][TAB + 2], tabLe[2][TAB + 2];
float Vd, Vc, Ap, sr, dt;

// ---------------------------------------------------------------- state
double theta;               // crank angle in degrees, 0..720
float omega;                // rad/s
float wheelV;               // vehicle speed m/s
float idleAir, idleInt, thrEff, thrTo, thrK, thrCmd; float upT;       // thrTo: where the throttle is going, thrEff: where it is now
float nzS;                  // keeps the loudness of a hiss the same at every simulation rate
float knockRet, turboW[2], compM[2], wgPos[2], wgInt[2], wgSee[2], wgSlow[2], bovOpen;
int cut, cutFuel, running, overrun, limOn, limBang; float limT, tcRet, limRet, limSkip, limAcc, limThr, limSoft, limK, limLp[4], plateK; float idleArea, rpmF, rpmA, rpmS;
float fuelPoolF[2], fuelPoolA[2], popE[2], popT[2], popFlash;
float cycW, cycAng, cycAir, cycFuel, cycEgtE, cycEgtM, cycPk, cycFr, cycKnock, cycTime, cycMis;
Rng rng;
int rAtm, rBox, rChg, rPlen, rColl[2], rMid[2], rMuf[2], rTur[2], nLine;
int ductPipe, pipCol[2], pipMid[2], popPipe[2], popC0[2], popCn[2];
float shiftT, syncT, slipT, blipT, blipW, blipRise, blipF; int blip, shiftCut;      // blip: 1 the revs climb with the clutch open, 2 they fall onto the new gear, 0 done
 int curGear, wantGear, syncTo;      // syncTo: after a change the engine must fall (+1) or rise (-1) to the new speed
float outEx[2][MAXN], outIn[MAXN], outMe[MAXN], outBo[MAXN];
float drvW, drvA, clutchCap, clutchT, clutchPhi, lockF, shake;     // gearbox side: speed, its rate of change, torque through the clutch, twist of its springs, how much it holds
float clX[5], clY[5], clC[5], clS[5], clD[5], clT[3], clA[3], stW, stA, stLp, stHp, stN, stLoad, stP[4], stT, turned, need = 0, prT, prA, prP[2], prF, prC; int stOn, igOn, asleep; float stC, stK, stKT, stM, stJ, stG, stL, stE[2], stF[2], stillT, stillG; Svf stB[6], stD[5], stS[4], prB; float stQ, stV, stU; float meP[2], meN; float shiftLen, dogT, dogA, dogX[4], dogY[4], dogC[4], dogS[4], dogD[4], dryN, dryE, kickT, kickL, qKick; Svf dryV[2]; float tcG, tcLim, tcAct, hcT, hcW, hcE, hcF, hcWas, hcLp; int hcN, hcGear; Svf hcV[3];
// turbo and supercharger: phase, breath, tones, rush of air, surge
float boSoft[2], boSk, boPh[2], boN[2][2], boG[2][6], boAir[2], boF[2], boSlow[2], boBase, boEven, boNow, boW0[2], boTop, boPush, lvSq, lvHold, boFlow, boK, boNk, bovN; Svf boW[2], boY[2], boZ[2], bovA, bovB, bovC, bovT; float boF1[2], boF2[2], boF3[2], bovHit, bovLp;
float boTooth, boCr, boGulp, boHiss[2], boNg[2], boNf[2], boNk1, boLp[2], chE, chA, chT, chWait, chLp, boLift, boTired, boSr; int chN; Svf boV[2], chF[4];
float lastTorque;
float fuelLHV, fuelAFR, fuelHv, fuelRON, fuelBurn;
float vibr;

// scope: one cycle of cylinder 1, one value per degree
#if EAES_VISUALS
float scope[SC_N][720];

// pressure in every pipe cell, 120 times per engine cycle: lets the page show the waves
float snap[SNB][SNC]; int snapBin, snapCells, blind;      // blind 1: nobody is looking, do not collect
#endif

Bp bpm[6];
// diesel: the modes of the metal, the contacts of one cycle, what is still ringing
enum { DM = 10, DC = 80 };
Bp dMode[DM]; float dAt[DC], dHow[DC], dWhere[DC], dBus[2], dHit[2], dRing, dTick, dSpan, dGap, dJit, dPush, dBeat, dBlow, dKs[6], dKc[6], dKr[6], dKi[6], dKd[6], dKg[MAXCYL][6], dKa[MAXCYL], dLate, dLateT, dClunk; int dN, dK, dWho, dLateW, dMain;
float tame, dSoft, tick, clat, blockLp, blockHp, prevSeat[MAXCYL * 2], exNz[2], exN2[2], inLp, inNz, bovJet, bovPk, dpSum;
float exFar[128]; unsigned farAt, farN; float farG;
Grain grain[3]; float rough, grStep, grOut[MAXCYL], grLate[MAXCYL]; Bp grMid[2]; Svf shellNz[2]; float grMidK, grNz, shellK, shellF, shellT, shellP, shellE[2], shellL[2], shellQ[2], shellA[2], shellB[2];                         // one per exhaust line, one for the intake
float exLine[2][64], exQ[2], exU[2], steepA, steepD, steepK, soundK, loudest; Shelf edge[3], fill[2], pvH[2]; Svf pvA[2][4]; float pvE[2], pvL[2], pvB[2]; int pvK; int coarse;      // steep fronts and clarity
unsigned exAt;

void moveGas(int a, int b, float m) {    // m in kg/s, a -> b
  Res &ra = res[a], &rb = res[b];
  Res& up = m >= 0 ? ra : rb;
  float h = m * up.g / (up.g - 1) * R * up.T;
  ra.dm -= m; ra.dE -= h; rb.dm += m; rb.dE += h;
}

// One pipe end facing a volume at (p0, T0) through an effective opening cda.
// Solves the orifice equation together with the characteristic that reaches the end from inside.
void pipeEnd(End& e, const Pipe& pp, float r1, float v1, float p1, float p0, float T0) {
  const float A = e.A, g = pp.g;
  float c1 = f_sqrt(g * p1 / r1), Z = r1 * c1;
  float ps = p1 - Z * v1;
  if (e.cda < 1e-8f) {
    e.mdot = 0; e.v = 0; e.pb = f_max(ps, 2000.0f); e.Fm = 0; e.Fe = 0; e.Fp = e.pb; return;
  }
  float a = f_min(e.cda / A, 1.0f);
  if (p0 > ps) {                                     // volume -> pipe
    float r0 = p0 / (R * T0), rr = f_clamp(f_max(ps, p1 * 0.5f) / p0, 0.53f, 1.0f);
    float K2 = 2 * r0 * e.cda * e.cda * rr;
    float rb = f_max(p1, 0.4f * p0) / (R * T0);
    float Zp = Z / (rb * A), d = p0 - ps;
    float m = 2 * d / (Zp + f_sqrt(Zp * Zp + 4 * d / K2));
    m = f_min(m, e.cda * p0 * 0.6847f / f_sqrt(R * T0));
    m = f_min(m, 0.95f * rb * A * f_sqrt(1.35f * R * T0));
    float pb = ps + Zp * m, v = m / (rb * A);
    e.mdot = m; e.v = v; e.pb = pb;
    e.Fm = m / A; e.Fp = pb + e.Fm * v; e.Fe = e.Fm * pp.cp * T0;
  } else {                                           // pipe -> volume
    float z = (1 - a * a) / (a * a), d = ps - p0;
    float v = 2 * d / (Z + f_sqrt(Z * Z + 2 * r1 * z * d));
    v = f_min(v, 0.98f * c1);
    float pt = p1 + 0.5f * r1 * v * v;
    v = f_min(v, e.cda * pt * 0.6847f * c1 / (A * p1 * g) * 1.183f);
    float pb = f_max(ps - Z * v, 2000.0f), T1 = p1 / (r1 * R);
    e.v = -v; e.pb = pb; e.Fm = -r1 * v; e.mdot = e.Fm * A;
    e.Fp = pb + r1 * v * v; e.Fe = e.Fm * (pp.cp * T1 + 0.5f * v * v);
  }
}

// One MUSCL-Hancock step for a run of cells [c0, c1) that share the same gas. Many pipes lie side by side
// in the arrays, so the loops are long and never stop at the end of a pipe: the slopes there are zero
// ("inner" is 0) and the flux through the ends is written over afterwards.
void stepCells(int c0, int c1, int p0, int p1, float gm) {
  const vf g = v_set(gm), ig1 = v_set(1 / (gm - 1)), g1 = v_set(gm - 1), half = v_set(0.5f), one = v_set(1.0f), two = v_set(2.0f), zero = v_set(0.0f);
  vf pr = one, pu = zero, pp = one, pc = one;        // left neighbour's right-hand state
  for (int i = c0; i < c1; i += VW) {
    vf r = v_load(rho + i), u = v_load(vel + i), p = v_load(prs + i), in = v_load(inner + i), h = v_load(hx + i);
    vf a = r - v_load(rho + i - 1), b = v_load(rho + i + 1) - r, q = a * b, dr = in * v_if_pos(q, two * q / (a + b));
    a = u - v_load(vel + i - 1); b = v_load(vel + i + 1) - u; q = a * b; vf du = in * v_if_pos(q, two * q / (a + b));
    a = p - v_load(prs + i - 1); b = v_load(prs + i + 1) - p; q = a * b; vf dp = in * v_if_pos(q, two * q / (a + b));
    vf ir = one / r;                                 // half a step in time, then both faces of each cell
    vf R0 = r - h * (u * dr + r * du), U0 = u - h * (u * du + dp * ir), P0 = p - h * (g * p * du + u * dp);
    vf cs = v_sqrt(g * p * ir); dr = dr * half; du = du * half; dp = dp * half;
    vf rR = R0 - dr, uR = U0 - du, pR = P0 - dp, nr = R0 + dr, nu = U0 + du, np = P0 + dp;
    vf rL = v_shift(pr, nr), uL = v_shift(pu, nu), pL = v_shift(pp, np), c = v_max(v_shift(pc, cs), cs);
    pr = nr; pu = nu; pp = np; pc = cs;
    vf SL = v_min(v_min(uL, uR) - c, zero), SR = v_max(v_max(uL, uR) + c, zero), w = one / (SR - SL), ss = SL * SR;      // HLL
    vf mL = rL * uL, mR = rR * uR, eL = pL * ig1 + half * mL * uL, eR = pR * ig1 + half * mR * uR;
    v_store(F0 + i, (SR * mL - SL * mR + ss * (rR - rL)) * w);
    v_store(F1 + i, (SR * (mL * uL + pL) - SL * (mR * uR + pR) + ss * (mR - mL)) * w);
    v_store(F2 + i, (SR * uL * (eL + pL) - SL * uR * (eR + pR) + ss * (eR - eL)) * w);
  }
  for (int k = p0; k < p1; k++) {
    Pipe& q = pipe[order[k]]; const End &a = q.e[0], &b = q.e[1]; int e = q.off + q.n;
    F0[q.off] = a.Fm; F1[q.off] = a.Fp; F2[q.off] = a.Fe; F0[e] = -b.Fm; F1[e] = b.Fp; F2[e] = -b.Fe;
  }
  const vf rMin = v_set(0.02f), pMin = v_set(3000.0f), uMax = v_set(950.0f), uMin = v_set(-950.0f), qMax = v_set(0.2f), Rg = v_set(R);
  for (int i = c0; i < c1; i += VW) {
    vf r = v_load(rho + i), u = v_load(vel + i), p = v_load(prs + i), k = v_load(kx + i), a0 = v_load(areaF + i), a1 = v_load(areaF + i + 1);
    vf m = r * u, E = p * ig1 + half * m * u;
    vf rn = v_max(r - k * (a1 * v_load(F0 + i + 1) - a0 * v_load(F0 + i)), rMin);
    vf mn = m - k * (a1 * v_load(F1 + i + 1) - a0 * v_load(F1 + i) - p * (a1 - a0));
    vf en = E - k * (a1 * v_load(F2 + i + 1) - a0 * v_load(F2 + i));
    vf un = mn / rn, au = v_max(un, zero - un), pn = v_max(g1 * (en - half * mn * un), pMin);
    un = v_max(v_min(un - v_load(fricC + i) * au * un, uMax), uMin);                       // wall friction
    pn = pn + (rn * Rg * v_load(wallC + i) - pn) * v_min(v_load(heatC + i) * au, qMax);    // wall heat (Reynolds analogy)
    v_store(rho + i, rn); v_store(vel + i, un); v_store(prs + i, pn);
  }
  for (int k = p0; k < p1; k++) {                    // glass wool: damps high frequencies
    Pipe& q = pipe[order[k]]; if (q.lin > 0) { float* u = vel + q.off; for (int i = 0; i < q.n; i++) u[i] *= 1 - q.lin; }
    if (q.absorb <= 0) continue;
    float* u = vel + q.off; float ab = q.absorb, prev = u[0];
    for (int i = 1; i < q.n - 1; i++) { float c = u[i]; u[i] = c + ab * (prev - 2 * c + u[i + 1]); prev = c; }
  }
}

int addPipe(int type, int owner, float Lmm, float d0mm, float d1mm, float g, float T0, float Tw, float cellMm) {
  Pipe& q = pipe[npipe]; int id = npipe++;
  float L = f_max(Lmm, 10.0f) * 1e-3f, dxm = f_max(cellMm * 1e-3f, dt * (g < 1.36f ? 1480.0f : 1150.0f));
  int n = (int)(L / dxm + 0.5f); if (n < 3) n = 3;
  q.off = 0; q.n = n; q.L = L; q.dx = f_max(L / n, dxm); q.g = g; q.cp = g / (g - 1) * R; q.Tw = Tw; q.T0 = T0; q.absorb = q.lin = 0; q.type = type; q.owner = owner;
  q.d0 = d0mm * 1e-3f; q.d1 = d1mm * 1e-3f; float dm = 0.5f * (q.d0 + q.d1);
  q.fric = 0.5f * 0.03f / dm * dt; q.htc = 0.03f / (2 * dm) * dt * 1.6f;
  for (int s = 0; s < 2; s++) { End& e = q.e[s]; e = End(); float d = s ? q.d1 : q.d0; e.A = PI * 0.25f * d * d; e.kind = BC_RES; e.idx = rAtm; e.cda = e.A; e.lpk = 0; }
  return id;
}
// Gives every pipe its place in the cell arrays, once friction and connections are known.
void placePipes() {
  float p0 = PV(ambP) * 1e5f;
  for (int i = 0; i < MAXCELL; i++) { rho[i] = 1.2f; prs[i] = p0; vel[i] = 0; inner[i] = 0; hx[i] = kx[i] = fricC[i] = heatC[i] = 0; wallC[i] = 300; areaF[i] = 1; F0[i] = F1[i] = F2[i] = 0; }
  int c = 16, k = 0;                                 // a margin before the first cell, for the loads to the left
  for (int gas = 0; gas < 2; gas++) {
    if (gas) { c = (c + 15) & ~15; cellSplit = c; pipeSplit = k; }
    for (int i = 0; i < npipe; i++) {
      Pipe& q = pipe[i]; if ((q.g < 1.36f) != (gas == 1)) continue;
      if (c + q.n + 24 > MAXCELL) q.n = 3;
      order[k++] = i; q.off = c;
      for (int j = 0; j <= q.n; j++) { float d = f_lerp(q.d0, q.d1, (float)j / q.n); areaF[c + j] = PI * 0.25f * d * d; }
      for (int j = 0; j < q.n; j++) {
        int x = c + j; rho[x] = p0 / (R * q.T0); inner[x] = j > 0 && j < q.n - 1 ? 1.0f : 0.0f; hx[x] = 0.5f * dt / q.dx; kx[x] = dt / (q.dx * 0.5f * (areaF[x] + areaF[x + 1]));
        fricC[x] = q.fric; heatC[x] = q.htc; wallC[x] = q.Tw;
        for (int en = 0; en < 2; en++) if (i == (en ? q.n - 1 : 0) && q.e[en].kind == BC_RES && res[q.e[en].idx].junc) fricC[x] += 0.3f * 0.5f / q.dx * dt;   // the merge costs some of the speed
      }
      c += q.n + 1;                                  // one idle cell between pipes
    }
  }
  ncell = (c + 15) & ~15;
}
void connect(int p, int s, int r) { pipe[p].e[s].kind = BC_RES; pipe[p].e[s].idx = r; }
void openEnd(int p, int s) {
  End& e = pipe[p].e[s]; e.kind = BC_RES; e.idx = rAtm; e.radiates = 1;
  float a = f_sqrt(e.A / PI), c = pipe[p].g < 1.36f ? 520.0f : 343.0f;   // reflection falls off around ka = 1
  e.lpk = 1 - f_exp(-0.9f * c / a * dt);
}
int addRes(float V, float T0, float g) { res[nres].set(V, PV(ambP) * 1e5f, T0, g); return nres++; }

// ---------------------------------------------------------------- tables
float camLift(float a, float ctr, float dur1, float lift, float shape) {
  // duration is quoted at 1 mm: widen it to the seat
  float x1 = f_pow(1 - f_sqrt(f_min(1.0f / f_max(lift, 1.2f), 0.95f)), 1 / shape);
  float half = 0.5f * dur1 / f_max(x1, 0.2f);
  float d = a - ctr; if (d > 360) d -= 720; if (d < -360) d += 720;
  float x = f_abs(d) / half; if (x >= 1) return 0;
  float y = 1 - f_pow(x, shape); return lift * y * y;
}
float valveCda(float n, float dmm, float lmm) {
  if (lmm <= 0) return 0;
  float A = PI * 0.25f * dmm * dmm * 1e-6f, mx = 0.60f * PV(headFlow), x = lmm / dmm;
  return n * A * mx * f_tanh(4 * 0.66f * x / mx);
}
void buildTables() {
  float B = PV(bore) * 1e-3f, S = PV(stroke) * 1e-3f, L = f_max(PV(rod) * 1e-3f, S * 0.6f), r = S / 2;
  Ap = PI * 0.25f * B * B; Vd = Ap * S; Vc = Vd / (f_max(PV(cr), 4.0f) - 1);
  for (int i = 0; i <= TAB + 1; i++) {
    float a = i * 720.0f / TAB, t = a * PI / 180;
    float s = f_sin(t), x = r * (1 - f_cos(t)) + L - f_sqrt(L * L - r * r * s * s);
    tabV[i] = Vc + Ap * x;
    for (int k = 0; k < 2; k++) {
      float dd = k ? PV(vvlDur) : 0, dl = k ? PV(vvlLift) : 0;
      float li = camLift(a, 360 + PV(inCtr), PV(inDur) + dd, PV(inLift) + dl, PV(camShape));
      float le = camLift(a, 360 - PV(exCtr), PV(exDur) + dd, PV(exLift) + dl, PV(camShape));
      tabLi[k][i] = li; tabLe[k][i] = le;
      tabIn[k][i] = valveCda(PV(nIn), PV(dIn), li); tabEx[k][i] = valveCda(PV(nEx), PV(dEx), le);
    }
  }
}

void fuelSetup() {
  switch ((int)(PV(fuel) + 0.5f)) {
    case 1: fuelLHV = 27.0e6f; fuelAFR = 9.8f; fuelHv = 820e3f; fuelRON = f_max(PV(ron), 106.0f); fuelBurn = 0.92f; break;
    case 2: fuelLHV = 42.8e6f; fuelAFR = 14.5f; fuelHv = 0; fuelRON = 200; fuelBurn = 1; break;
    case 3: fuelLHV = 20.0e6f; fuelAFR = 6.45f; fuelHv = 1100e3f; fuelRON = f_max(PV(ron), 110.0f); fuelBurn = 0.88f; break;
    default: fuelLHV = 43.2e6f; fuelAFR = 14.6f; fuelHv = 320e3f; fuelRON = PV(ron); fuelBurn = 1;
  }
}

float thrA, turbA;

// A change of parts while the engine turns (another exhaust, another quality): the gas that is in the pipes, in the plenum and in the cylinders stays where it is.
// Started again from the air outside, a throttled engine would swallow a full plenum at once: one clear blip of the throttle that nobody gave
struct Kept { Res res[MAXRES]; Pipe pipe[MAXPIPE]; float rho[MAXCELL], vel[MAXCELL], prs[MAXCELL]; Cyl cyl[MAXCYL]; int nres, npipe, ncyl, box, chg, plen; float Vd, Vc, thrEff, thrTo, idleAir, compM[2], wgPos[2], wgInt[2], wgSlow[2]; } was;
void remember() {
  for (int i = 0; i < nres; i++) was.res[i] = res[i]; for (int i = 0; i < npipe; i++) was.pipe[i] = pipe[i]; for (int i = 0; i < ncell; i++) { was.rho[i] = rho[i]; was.vel[i] = vel[i]; was.prs[i] = prs[i]; } for (int i = 0; i < ncyl; i++) was.cyl[i] = cyl[i];
  was.nres = nres; was.npipe = npipe; was.ncyl = ncyl; was.box = rBox; was.chg = rChg; was.plen = rPlen; was.Vd = Vd; was.Vc = Vc; was.thrEff = thrEff; was.thrTo = thrTo; was.idleAir = idleAir; for (int k = 0; k < 2; k++) { was.compM[k] = compM[k]; was.wgPos[k] = wgPos[k]; was.wgInt[k] = wgInt[k]; was.wgSlow[k] = wgSlow[k]; }
}
void sameGas(int to, int from) { Res& a = res[to]; const Res& b = was.res[from]; if (a.fixed || b.fixed || !(b.p > 0) || !(b.T > 0)) return; a.p = b.p; a.T = b.T; if (!a.junc) { a.m = a.p * a.V / (R * a.T); a.E = a.p * a.V / (a.g - 1); } }
void putBack() {
  if (!was.npipe) return;
  for (int i = 0; i < npipe; i++) for (int k = 0; k < was.npipe; k++) if (pipe[i].type == was.pipe[k].type && pipe[i].owner == was.pipe[k].owner) {
    const Pipe &a = pipe[i], &b = was.pipe[k];
    for (int j = 0; j < a.n; j++) { const float x = f_clamp((j + 0.5f) / a.n * b.n - 0.5f, 0, (float)(b.n - 1)); const int c = (int)x, d = c + 1 < b.n ? c + 1 : c; const float f = x - c; rho[a.off + j] = f_lerp(was.rho[b.off + c], was.rho[b.off + d], f); vel[a.off + j] = f_lerp(was.vel[b.off + c], was.vel[b.off + d], f); prs[a.off + j] = f_lerp(was.prs[b.off + c], was.prs[b.off + d], f); }
    for (int e = 0; e < 2; e++) if (a.e[e].kind == BC_RES && b.e[e].kind == BC_RES) sameGas(a.e[e].idx, b.e[e].idx);
    break;
  }
  if (rBox != rAtm) sameGas(rBox, was.box); if (rChg != rAtm) sameGas(rChg, was.chg); if (rPlen != rAtm) sameGas(rPlen, was.plen);
  if (ncyl == was.ncyl && f_abs(Vd / was.Vd - 1) < 0.01f && f_abs(Vc / was.Vc - 1) < 0.01f) for (int i = 0; i < ncyl; i++) { Cyl& c = cyl[i]; if (f_abs(c.offs - was.cyl[i].offs) > 0.5f) continue; const Cyl n = c; c = was.cyl[i]; c.inPipe = n.inPipe; c.exPipe = n.exPipe; c.offs = n.offs; c.odd = n.odd; c.line = n.line; }
  thrEff = was.thrEff; thrTo = was.thrTo; idleAir = was.idleAir; for (int k = 0; k < 2; k++) { compM[k] = was.compM[k]; wgPos[k] = was.wgPos[k]; wgInt[k] = was.wgInt[k]; wgSlow[k] = was.wgSlow[k]; }
}
void build1(float sampleRate, int keep) {
  if (keep) remember();
  float oldW = omega; double oldTh = theta; float oldT0 = turboW[0], oldT1 = turboW[1]; int oldGear = curGear; float oldV = wheelV, oldRet = knockRet;
  float oldIdle = idleInt; int oldRun = running;
  sr = sampleRate; dt = 1 / sr; cdt = 8 * dt; clk = 7;
  ncyl = (int)f_clamp(PV(ncyl), 1, MAXCYL);
  buildTables(); fuelSetup();
  npipe = ncell = nres = 0;
  float Ta = PV(ambT), pa = PV(ambP) * 1e5f, gi = 1.4f, ge = 1.33f;
  rAtm = addRes(1, Ta, gi); res[rAtm].fixed = 1;
  float cellI = PV(cellMm) * 0.8f, cellE = PV(cellMm);
  int itb = PV(itb) > 0.5f, forced = (int)(PV(forced) + 0.5f);

  // intake side
  rBox = addRes(f_max(PV(boxVol), 0.3f) * 1e-3f, Ta, gi);
  float ductD = PV(ductDia) * 1e-3f; ductPipe = -1;
  thrA = PI * 0.25f * PV(thrDia) * PV(thrDia) * 1e-6f * 0.86f;
  int direct = itb && !forced;                       // open trumpets
  if (!direct) {
    ductPipe = addPipe(6, 0, PV(ductLen), PV(ductDia), PV(ductDia), gi, Ta, Ta + 5, cellI);
    openEnd(ductPipe, 0); connect(ductPipe, 1, rBox);
    pipe[ductPipe].e[1].cda = PI * 0.25f * ductD * ductD * 0.8f * f_clamp(PV(filterFlow), 0.05f, 1.2f);
  }
  rChg = forced ? addRes(f_max(0.0035f, Vd * ncyl * 1.2f), Ta + 15, gi) : rBox;
  rPlen = direct ? rAtm : addRes(f_max(PV(plenVol), 0.05f) * 1e-3f, Ta + 10, gi);

  // exhaust side
  int mode = (int)(PV(exMode) + 0.5f);               // 0 open stubs, 1 one line, 2 one line per bank, 3 4-2-1
  nLine = mode == 2 ? 2 : 1;
  int cross = nLine == 2 ? (int)(PV(cross) + 0.5f) : 0;   // 1 H, 2 X
  float cA = PI * 0.25f * PV(colDia) * PV(colDia) * 1e-6f, tA = PI * 0.25f * PV(tailDia) * PV(tailDia) * 1e-6f;
  float pA = PI * 0.25f * PV(priDia) * PV(priDia) * 1e-6f;
  int perLine = (ncyl + nLine - 1) / nLine;
  float Tcol = 850;
  if (mode != 0) {
    for (int l = 0; l < nLine; l++) {
      rColl[l] = addRes(f_max(2.0e-4f, pA * perLine * 0.06f + cA * 0.05f), Tcol, ge);
      rTur[l] = forced == 1 ? addRes(f_max(3.0e-4f, cA * 0.12f), Tcol - 100, ge) : rColl[l];
      if (forced != 1) res[rColl[l]].junc = 1;
      rMid[l] = addRes(f_max(2.5e-4f, cA * 0.1f), Tcol - 150, ge);
      res[rMid[l]].junc = 1;
      int c = addPipe(3, l, PV(colLen), PV(colDia), PV(colDia), ge, Tcol, 650, cellE);
      pipCol[l] = c; connect(c, 0, rTur[l]); connect(c, 1, rMid[l]);
      if (PV(cat) > 0.5f) { pipe[c].fric += 1.6f * dt / (2 * pipe[c].L); pipe[c].absorb = 0.03f; }   // honeycomb: a distributed loss
      int m = addPipe(4, l, PV(midLen), PV(colDia), PV(colDia), ge, Tcol - 200, 520, cellE);
      pipMid[l] = m; connect(m, 0, rMid[l]);
      if (PV(mufVol) > 0.2f) {
        int through = PV(mufType) < 0.5f;
        if (through) {                                // straight-through: the gas goes past, the chamber hangs on the side
          rMuf[l] = addRes(1e-3f, Tcol - 300, ge); res[rMuf[l]].junc = 1;
          int ch = addRes(PV(mufVol) * 1e-3f, Tcol - 330, ge), nk = addPipe(8, l, 45, PV(colDia) * 1.1f, PV(colDia) * 1.1f, ge, Tcol - 320, 430, cellE);
          connect(nk, 0, rMuf[l]); connect(nk, 1, ch); // Wool and a perforated tube, not an empty bottle: the way into the chamber resists the flow. Without this resistance it
          // resonates at one frequency and swallows the very note of the engine.
          pipe[nk].absorb = 0.24f; pipe[nk].lin = f_min(1.1f * 560 * dt / pipe[nk].L, 0.6f);
        } else rMuf[l] = addRes(PV(mufVol) * 1e-3f, Tcol - 300, ge);
        connect(m, 1, rMuf[l]);
        // the packed silencer: absorption acts along the pipe that crosses it
        pipe[m].absorb = 0.22f * PV(mufAbs);
        int t = addPipe(5, l, PV(tailLen), PV(tailDia), PV(tailDia) * PV(tailTaper), ge, Tcol - 330, 420, cellE);
        connect(t, 0, rMuf[l]); openEnd(t, 1); pipe[t].absorb = 0.12f * PV(mufAbs);
        if (!through) pipe[t].e[0].cda = tA * f_lerp(0.95f, 0.7f, PV(mufAbs));
      } else {
        rMuf[l] = addRes(f_max(2.0e-4f, cA * 0.08f), Tcol - 250, ge); res[rMuf[l]].junc = 1;
        connect(m, 1, rMuf[l]);
        int t = addPipe(5, l, PV(tailLen), PV(tailDia), PV(tailDia) * PV(tailTaper), ge, Tcol - 250, 450, cellE);
        connect(t, 0, rMuf[l]); openEnd(t, 1);
      }
    }
    // In an X the two streams touch but each keeps its own direction. One shared volume would let all the gas leave through
    // a single tailpipe while the other one breathes cold air, for ever: so it is a very short, wide passage instead.
    if (cross) { float cd = PV(colDia) * (cross == 2 ? 0.95f : 0.8f); int h = addPipe(7, 0, cross == 2 ? 90 : 220, cd, cd, ge, Tcol - 150, 600, cellE); connect(h, 0, rMid[0]); connect(h, 1, rMid[1]); pipe[h].fric += (cross == 2 ? 6.0f : 2.0f) * dt / (2 * pipe[h].L); }   // pulses cross easily, a steady stream does not
  }
  int pairRes[8]; for (int i = 0; i < 8; i++) pairRes[i] = -1;
  for (int i = 0; i < ncyl; i++) {
    Cyl& c = cyl[i]; c = Cyl();
    c.offs = cylIn[i].fire; c.line = nLine == 2 ? (int)cylIn[i].line : 0;
    c.V = Vc; c.T = 400; c.p = pa; c.mb = 0; 
    // runner: left = plenum side, right = valve side
    int r = addPipe(0, i, PV(runLen), PV(runDia) * PV(runTaper), PV(runDia), gi, Ta + 15, Ta + 45, cellI);
    connect(r, 0, rPlen);
    if (direct) openEnd(r, 0);
    if (itb) pipe[r].e[0].throttled = 1; else pipe[r].e[0].cda *= 0.95f;
    pipe[r].e[1].kind = BC_CYLIN; pipe[r].e[1].idx = i; c.inPipe = r;
    float un = ncyl > 1 ? ((i * 5 + 2) % ncyl) / (float)(ncyl - 1) - 0.5f : 0;   // uneven headers
    c.odd = ODD[i & 15] * PV(spread);                // castings, injectors, bends: every cylinder has its own small habits
    int e = addPipe(1, i, PV(priLen) * (1 + 2 * un * PV(priUneven) + 0.05f * c.odd), PV(priDia), PV(priDia) * PV(priTaper), ge, 900, 720, cellE);
    pipe[e].e[0].kind = BC_CYLEX; pipe[e].e[0].idx = i; c.exPipe = e;
    if (mode == 0) openEnd(e, 1);
    else if (mode == 3) {
      int gr = (int)f_clamp(cylIn[i].group, 0, 7);
      if (pairRes[gr] < 0) {
        pairRes[gr] = addRes(f_max(1.5e-4f, pA * 0.12f), 850, ge); res[pairRes[gr]].junc = 1;
        int s = addPipe(2, gr, PV(secLen), PV(secDia), PV(secDia), ge, 850, 680, cellE);
        connect(s, 0, pairRes[gr]); connect(s, 1, rColl[c.line]);
      }
      connect(e, 1, pairRes[gr]);
    } else connect(e, 1, rColl[c.line]);
  }
  placePipes();
  nj = nje = 0; nzS = f_sqrt(sr / 48000.0f);
  for (int i = 0; i < nres; i++) if (res[i].junc) jRes[nj++] = i;
  for (int i = 0; i < npipe; i++) for (int s = 0; s < 2; s++) if (pipe[i].e[s].kind == BC_RES && res[pipe[i].e[s].idx].junc) { jeP[nje] = i; jeS[nje++] = s; }
  turbA = PV(turbArea) * 1e-4f / nLine;
  idleArea = PI * 0.25f * PV(runDia) * PV(runDia) * PV(runTaper) * PV(runTaper) * 1e-6f * ncyl * 0.93f;

  // state that starts from zero
  for (int k = 0; k < 2; k++) { turboW[k] = 0; compM[k] = 0; wgPos[k] = wgInt[k] = wgSee[k] = wgSlow[k] = 0; fuelPoolF[k] = fuelPoolA[k] = popE[k] = popT[k] = 0; exNz[k] = exN2[k] = 0; boSoft[k] = 0; boPh[k] = k; boW0[k] = turboW[k]; boN[k][0] = boN[k][1] = boAir[k] = boF[k] = boSlow[k] = 0; boW[k] = boY[k] = boZ[k] = Svf(); boF1[k] = boF2[k] = boF3[k] = 0; for (int i = 0; i < 6; i++) boG[k][i] = 0; }
  static const float fq[6] = {420, 760, 1250, 2050, 3300, 5200};
  for (int i = 0; i < 6; i++) { bpm[i].set(fq[i] * f_clamp(1.15f - 0.02f * ncyl * PV(bore) / 86, 0.75f, 1.2f), 1.1f, sr); bpm[i].z1 = bpm[i].z2 = 0; }
  dieselBuild();
  if (!keep) drvW = drvA = clutchCap = clutchT = clutchPhi = lockF = shake = 0; meP[0] = meP[1] = meN = 0;
  tick = clat = blockLp = blockHp = inLp = inNz = bovJet = bovPk = bovN = dpSum = 0; bovA = bovB = bovC = bovT = Svf(); bovHit = bovLp = 0; boTooth = 4; boCr = boGulp = chE = chA = chT = chWait = chLp = boLift = 0; boTired = 1; chN = 0; boNk1 = 3.2f; boSr = f_pow(sr / 48000, PV(forced) > 1.5f && PV(scKind) < 3.5f ? 0.17f : 0.27f);      // the same at every quality
  for (int i = 0; i < 4; i++) chF[i] = Svf(); for (int k = 0; k < 2; k++) { boHiss[k] = boNg[k] = boNf[k] = boLp[k] = 0; boV[k] = Svf(); } exAt = farAt = 0; for (int i = 0; i < 128; i++) exFar[i] = 0; farN = (unsigned)f_clamp(PV(pipeGap) * 0.2f / 343 * sr + 0.5f, 0, 120); farG = 1 - 0.45f * f_clamp(PV(pipeGap) / 0.4f, 0, 1);
  for (int k = 0; k < 2; k++) { for (int i = 0; i < 64; i++) exLine[k][i] = 0; exQ[k] = exU[k] = 0; }
  {
    float A = PI * 0.25f * PV(tailDia) * PV(tailDia) * 1e-6f; steepA = 1 / A; steepK = PV(edge) * 0.52e-6f * sr; steepD = 24 * sr / 48000;
    // How civil a diesel is. The old ones, with a pump and a lot of compression, and the big ones of the lorries are all clatter. A common rail feeds the fire in small doses and the
    // engine wears covers and foam: from outside one hears the deep note of the exhaust, and the metal is only a murmur on top of it
    tame = PV(fuel) > 1.5f && PV(fuel) < 2.5f ? f_clamp((18.6f - PV(cr)) / 2.2f, 0, 1) * f_clamp(1.6f - Vd * 1e3f * 0.8f, 0.25f, 1) : 0;
    // how loud this engine is at its loudest, a first guess: the output stage learns the rest while it runs
    loudest = f_exp2((17.57f + 0.75f * 6.0206f * f_log2(f_max(Vd * ncyl * PV(redline) * 0.1f, 0.01f)) -10.08f * (PV(mufType) > 0.5f) -5.12f * (PV(forced) > 0.5f && PV(forced) < 1.5f) +4.13f * (PV(forced) > 1.5f) +0.38f * (PV(itb) > 0.5f) +(PV(forced) > 0.5f ? 10.5f : 1.0f) * (PV(fuel) > 1.5f && PV(fuel) < 2.5f) + (nLine == 1 && ncyl <= 5 && PV(exMode) > 0.5f ? (PV(fuel) > 1.5f && PV(fuel) < 2.5f ? 2.0f : PV(mufType) > 0.5f ? (PV(forced) > 0.5f ? 12.5f : 4.0f) : PV(forced) > 0.5f ? 5.0f : 9.0f) : 0.0f)) * 0.16610f);
    if (PV(evKw) > 0.5f) evReset(keep);
    boBase = loudest * (nLine == 2 && PV(forced) < 1.5f ? 0.27f : 0.36f); if (!keep) { lvSq = boBase * boBase * 0.02f; lvHold = boBase * 0.15f; } boNow = boBase * 0.3f; boPush = 0;
    boEven = PV(forced) > 1.5f ? 1 : f_clamp(f_pow(0.21f / (f_pow(1 + f_max(PV(boost), 0.1f), 0.2857f) - 1), 0.6f), 0.75f, 1.6f) * (PV(fuel) > 1.5f && PV(fuel) < 2.5f ? 1.45f : 1.0f);      // little boost turns the wheel slowly, yet it is still what one expects to hear
    boTop = PV(redline) / 60 * PV(scRatio); boFlow = f_max(Vd * ncyl * PV(redline) / 120 * 1.15f * (1 + PV(boost)) / nLine, 0.004f); boSk = 1 - f_exp(-TAU * (PV(forced) < 1.5f ? 4850 : 9500) * dt); boK = f_min(TAU * (PV(forced) > 1.5f ? 30 : 75) * dt, 1.0f); boNk = 1 / f_sqrt(boK / 6 * nzS * nzS);
    soundK = A * sr * 1.2f / (4 * PI) * (PV(fuel) > 1.5f && PV(fuel) < 2.5f ? 0.6f * (1 + 3.0f * tame) : 1.0f);      // a diesel breathes out through a filter with walls like paper
    rough = nLine == 2 ? (ncyl <= 4 ? 1.0f : 0.0f) : ncyl <= 5 ? 1.0f : ncyl <= 6 ? 0.65f : ncyl <= 8 ? 0.4f : 0.0f; grStep = 1 / (0.62f * f_min(720.0f * nLine / ncyl, 240.0f));
    // cylinders at the ends of a row have the longest way out, the ones in the middle the shortest; on top of that, every casting is a little different
    for (int i = 0; i < ncyl; i++) { const int n = ncyl > 2 * nLine ? ncyl / nLine : 2, j = nLine == 2 ? i % n : i; const float u = 2.0f * j / (n - 1) - 1, far = u * u - (n + 1) / (3.0f * (n - 1)); grOut[i] = PV(spread) * (0.95f * far + 0.5f * ODD[i]); grLate[i] = PV(spread) * (0.8f * far + 0.6f * ODD[(i * 5 + 3) & 15]); }
    shellK = PV(mufVol) > 0.2f && PV(exMode) > 0.5f ? 2.3f * sr * 1.2f / (4 * PI) * rough * GR_S * (PV(mufType) > 0.5f ? 0.5f : GR_O) * (ncyl > 5 ? 0.6f : 1.0f) : 0;
    const int oil = PV(fuel) > 1.5f && PV(fuel) < 2.5f; shellF = 1 - f_exp(-TAU * (oil ? 0.55f + 0.35f * tame : 1.0f) * GR_F * dt); shellT = oil ? 0.35f * GR_T : GR_T; shellP = oil ? 0 : GR_P;      // the filter of a diesel lets only the lowest part through
    shellQ[0] = shellQ[1] = shellA[0] = shellA[1] = shellB[0] = shellB[1] = 0;
    shellE[0] = shellE[1] = shellL[0] = shellL[1] = 0; shellNz[0] = shellNz[1] = Svf();
    limK = 1 - f_exp(-TAU * 2800 * dt); for (int k = 0; k < 4; k++) limLp[k] = 0; if (!keep) limSoft = 0;
    grMidK = rough * GR_M; grNz = 1 + rough * GR_N; for (int k = 0; k < 2; k++) { grMid[k].set(GR_H, 0.6f, sr); grMid[k].z1 = grMid[k].z2 = 0; }
    for (int k = 0; k < 3; k++) { grain[k] = Grain(); grain[k].g = grain[k].g0 = grain[k].g1 = 1; grain[k].t = 1; }
    const float e = f_min(PV(edge), 2.0f); const int dull = (PV(mufType) > 0.5f) + (PV(forced) > 0.5f && PV(forced) < 1.5f);      // chambers and turbines take the bite away
    for (int k = 0; k < 2; k++) edge[k].set(dull ? 2300.0f : 4200.0f, (6.0f + 4 * dull) * e, sr); edge[2].set(3200, 6 * e, sr); pvK = PV(evKw) > 0 ? -1 : (int)(PV(pipeKind) + 0.5f); { const float wool = PV(mufAbs) > 0.1f ? -10.0f : -2.5f; for (int k = 0; k < 2; k++) { pvH[k].set(pvK == 1 ? 750.0f : pvK == 2 ? EX_R : 560.0f, pvK == 1 ? 7.0f : pvK == 2 ? -8.0f : wool, sr); pvE[k] = pvL[k] = pvB[k] = 0; for (int j = 0; j < 4; j++) pvA[k][j] = Svf(); } }
    coarse = PV(cellMm) > 40; if (coarse) { steepK *= 1.8f; const float c = PV(cellMm) > 78 ? 1.35f : 1; for (int k = 0; k < 2; k++) fill[k].set(1700 / c, 11 * c, sr); }      // longer cells swallow the high notes: give them back
  }
  omega = 0; theta = 0; idleInt = PV(fuel) > 1.5f && PV(fuel) < 2.5f ? 0.15f : 0; overrun = 0; rpmF = rpmA = rpmS = 0; popWin = 0; idleAir = 0; thrEff = thrTo = 0; knockRet = 0; cut = cutFuel = limOn = limBang = 0; limT = tcRet = limRet = limSkip = limAcc = 0; limThr = 1; running = 0; bovOpen = 0;
  cycW = cycAng = cycAir = cycFuel = cycEgtE = cycEgtM = cycPk = cycFr = cycKnock = cycTime = cycMis = 0;
  if (keep) { omega = oldW; theta = oldTh; turboW[0] = oldT0; turboW[1] = oldT1; curGear = oldGear; wheelV = oldV; knockRet = oldRet; rpmF = rpmA = rpmS = oldW * 9.5493f; idleInt = oldIdle; running = oldRun; }
  for (int k = 0; k < 5; k++) { static const float f[5] = {88, 196, 455, 1130, 2450}, t[5] = {0.034f, 0.021f, 0.012f, 0.006f, 0.0028f}; const float w = TAU * f[k] * dt; clS[k] = f_sinq(wrap(w)); clC[k] = f_sinq(wrap(w + PI * 0.5f)); clD[k] = f_exp(-dt / t[k]); clX[k] = clY[k] = 0; }
  for (int k = 0; k < 3; k++) clT[k] = clA[k] = 0; for (int k = 0; k < 4; k++) stP[k] = 0; prP[0] = prP[1] = 0; stLp = stHp = stN = stLoad = prA = 0; for (int k = 0; k < 6; k++) stB[k] = Svf(); prB = Svf(); for (int k = 0; k < 5; k++) stD[k] = Svf(); for (int k = 0; k < 4; k++) stS[k] = Svf(); stQ = stV = stU = stOv = 0; stCv = 1; stE[0] = stE[1] = stF[0] = stF[1] = 0; stillT = 0; if (!keep) stillG = 0; prF = prC = stL = stC = stJ = 0; stG = 1; if (!keep) { stK = stKT = stM = stW = stA = stT = turned = prT = 0; stOn = igOn = asleep = 0; }
  syncT = slipT = 0; syncTo = 0; shiftLen = PV(shiftMs) * 1e-3f; qKick = 1; dogT = dogA = kickT = kickL = dryN = dryE = 0; dryV[0] = dryV[1] = hcV[0] = hcV[1] = hcV[2] = Svf(); tcG = 1; tcLim = tcAct = 0; hcT = hcW = hcE = hcF = hcWas = hcLp = 0; hcN = hcGear = 0;
  // the gearbox case as a bell that is not much of a bell: what the dogs strike when they bite
  { static const float f[4] = {165, 590, 1240, 2350}, t[4] = {0.016f, 0.008f, 0.005f, 0.0028f}; for (int k = 0; k < 4; k++) { const float w = TAU * f[k] * dt; dogS[k] = f_sinq(wrap(w)); dogC[k] = f_sinq(wrap(w + PI * 0.5f)); dogD[k] = f_exp(-dt / t[k]); dogX[k] = dogY[k] = 0; } }
  if (!keep) { wheelV = 0; curGear = 0; shiftT = 0; wantGear = 0; blip = shiftCut = 0; for (int i = 0; i < T_COUNT; i++) T_[i] = 0; }
  // cylinders start with the right amount of gas for their volume
  for (int i = 0; i < ncyl; i++) {
    Cyl& c = cyl[i]; float a = (float)theta - c.offs; while (a < 0) a += 720; while (a >= 720) a -= 720;
    c.V = tabV[(int)(a * TAB / 720)]; float m = pa * c.V / (R * 400);
    c.ma = m; c.mf = 0; c.mb = 0; c.U = m * cylE(400); c.p = pa; c.T = 400; c.prevB = a > 360 ? a - 720 : a; c.fired = 1; c.burnAdj = c.clack = 1; c.residual = 0.1f;
  }
  if (keep) putBack();
}

// ---------------------------------------------------------------- one cylinder, one step

float curAdv, curLam, curBurnBase, curSp, cdt, vvNow, popWin; int vkNow; unsigned clk;
int diesel;

void planBurn(Cyl& c) {                       // called about 70 degrees before TDC
  float m = c.ma + c.mf + c.mb;
  float lam = c.mf > 1e-9f ? c.ma / (c.mf * fuelAFR) : 9;
  c.residual = f_lerp(c.residual, c.mb / m, 0.5f);
  float xr = c.mb / m;
  float var = PV(cyclic) * (0.018f + 0.55f * xr * xr);
  float d = curBurnBase * (1 + 2.6f * (lam - 0.9f) * (lam - 0.9f)) * (1 + 2.0f * xr) * f_max(0.45f, 1 + var * rng.gauss());
  c.dur = f_clamp(d, 18, 130);
  float adv;
  if (diesel && PV(ignAuto) > 0.5f) adv = 4.5f + 0.0032f * omega * 9.5493f;
  else if (PV(ignAuto) > 0.5f) adv = 0.518f * c.dur - PV(ca50) - knockRet;
  else {
    float rpm = omega * 9.5493f, a;
    if (rpm < 1000) a = PV(advLow);
    else if (rpm < 4000) a = f_lerp(PV(advLow), PV(advMid), (rpm - 1000) / 3000);
    else a = f_lerp(PV(advMid), PV(advHigh), f_clamp((rpm - 4000) / f_max(PV(redline) - 4000, 500.0f), 0, 1));
    float load = f_clamp(TV(map) / 1.0f, 0.2f, 1.0f);
    adv = a + PV(advVac) * (1 - load) * 1.25f - (PV(ignAuto) < 0.25f ? knockRet * 0.0f : knockRet);
  }
  // idle: small spark corrections keep the speed steady
  if (thrCmd < 0.03f && !diesel) { float e = (PV(idle) - 0.5f * (rpmF + omega * 9.5493f)) / PV(idle); adv += (e > 0 ? f_min(e * 130, 13.0f) : f_max(e * 110, -24.0f)) - 12; }
  c.clack = diesel ? (1 + f_clamp(0.38f * grOut[&c - cyl], -0.4f, 0.5f)) * f_clamp(1 + 0.2f * rng.gauss(), 0.4f, 1.8f) : 1 + rough * (0.3f * grOut[&c - cyl] + 0.12f * PV(cyclic) * rng.gauss());      // no two knocks of a diesel are the same: the metal between cylinder and ear differs, and so does the delay
  c.burnAdj = 1 + 0.03f * c.odd + PV(cyclic) * (0.007f + 0.3f * xr * xr) * rng.gauss();
  c.sp = -f_clamp(adv + 1.2f * c.odd - limRet - tcRet, -28, 65);
  c.spark = 1;
  if (lam > 1.75f || lam < 0.5f || xr > 0.70f || m < 1e-7f) c.spark = 0;
  if (!diesel && c.spark && xr > 0.46f && rng.uni() < (xr - 0.46f) * (thrCmd < 0.03f && PV(vvt) > 0.5f ? 0.4f : 1.5f) * PV(cyclic)) c.spark = 0;      // a modern one hardly ever misses a beat at idle
  if (cut && !cutFuel) c.spark = 0;
  if (limSkip > 0 && !diesel) { limAcc += limSkip; if (limAcc >= 1) { limAcc -= 1; c.spark = 0; } }
  if (popWin > 0 && thrCmd < 0.05f && overrun && rng.uni() < 0.5f) c.spark = 0;
  if (PV(ignition) < 0.5f || asleep) c.spark = 0;
  curAdv = -c.sp;
}

void stepCyl(Cyl& c, float th, float dthDeg, int vk, float vvtA, float& W) {
  float a = th - c.offs; if (a < 0) a += 720; if (a >= 720) a -= 720;
  float V1 = tabAt(tabV, a), dV = V1 - c.V;
  float ai = a + vvtA; if (ai >= 720) ai -= 720;
  float ci = tabAt(tabIn[vk], ai), ce = tabAt(tabEx[vk], a);
  c.liftIn = tabAt(tabLi[vk], ai); c.liftEx = tabAt(tabLe[vk], a);
  float m = c.ma + c.mf + c.mb;
  float b = a > 360 ? a - 720 : a;                   // -360..360, 0 = firing TDC

  // compression / expansion work, second order in time
  float g = 1 + R / (CV0 + CVB * c.T);
  float pm = c.p * (1 - 0.5f * g * dV / c.V);
  c.U -= pm * dV; W += (pm - PV(ambP) * 1e5f) * dV; c.w += (pm - PV(ambP) * 1e5f) * dV;

  // intake valve
  Pipe& pi = pipe[c.inPipe]; End& ei = pi.e[1]; ei.cda = ci;
  int li = pi.off + pi.n - 1;
  pipeEnd(ei, pi, rho[li], -vel[li], prs[li], c.p, c.T);
  float md = -ei.mdot;                               // into the cylinder
  c.mdIn = md;
  if (md > 0) {
    float dm = md * dt, Tin = prs[li] / (rho[li] * R), fresh = dm;
    c.U += dm * (cylE(Tin) + R * Tin);
    if (c.bufM > 1e-9f) {
      float d = f_min(dm, c.bufM), k = d / c.bufM, bb = c.bufB * k, ff = c.bufF * k;
      c.mb += bb; c.mf += ff; c.ma += d - bb - ff; c.bufM -= d; c.bufB -= bb; c.bufF -= ff; fresh -= d;
    }
    c.ma += fresh; c.airCyc += fresh;
    if (!diesel && !cutFuel) {
      float f = fresh / (curLam * fuelAFR); c.mf += f; c.fuelCyc += f;
      c.U += f * (cylE(Tin) - 0.55f * fuelHv);       // part of the fuel evaporates in the charge
    }
  } else if (md < 0) {
    m = c.ma + c.mf + c.mb;
    float dm = f_min(-md * dt, 0.3f * m), k = dm / m;
    c.U -= dm * (c.U / m + R * c.T);
    c.bufM += dm; c.bufB += c.mb * k; c.bufF += c.mf * k;
    c.ma -= c.ma * k; c.mf -= c.mf * k; c.mb -= c.mb * k;
  }
  // exhaust valve
  Pipe& pe = pipe[c.exPipe]; End& ee = pe.e[0]; ee.cda = ce;
  int le = pe.off;
  pipeEnd(ee, pe, rho[le], vel[le], prs[le], c.p, c.T);
  c.mdEx = ee.mdot;
  if (ee.mdot > 0) {
    m = c.ma + c.mf + c.mb;
    float dm = f_min(ee.mdot * dt, 0.3f * m), k = dm / m;
    c.U -= dm * (c.U / m + R * c.T); c.egtM += dm; c.egtE += dm * c.T;
    fuelPoolF[c.line] += c.mf * k; fuelPoolA[c.line] += c.ma * k;
    c.ma -= c.ma * k; c.mf -= c.mf * k; c.mb -= c.mb * k;
  } else if (ee.mdot < 0) {
    float dm = -ee.mdot * dt, Tin = prs[le] / (rho[le] * R);
    c.U += dm * (cylE(Tin) + R * Tin); c.mb += dm;
  }

  // ignition and burning
  if (b > -75 && b < 60 && !c.armed) { c.armed = 1; c.fired = 0; planBurn(c); c.ki = 0; c.knocked = 0; }
  if (b > 200 || b < -200) { c.armed = 0; }
  if (c.armed && !c.fired && b >= c.sp && b < 90) {
    c.fired = 1;
    if (diesel) {
      float lamMin = f_max(1.25f, PV(lamFull)), dem = f_max(thrCmd, idleAir), q = c.ma / (fuelAFR * lamMin) * f_clamp(dem, 0, 1);
      if (cut || PV(ignition) < 0.5f || asleep) q = 0; q *= 1 - limSkip;
      if (q > 0) clat += 0.16f * c.clack, dWho = (int)(&c - cyl), dMain = 0;             // the first small dose of fuel, just ahead of the main one
      c.injM = q; c.mf += q; c.fuelCyc += q; c.delay = 0; c.spark = 0; c.burning = q > 1e-9f ? 2 : 0;
    } else if (c.spark) {
      c.burning = 1; c.mfb = f_min(c.mf, c.ma / fuelAFR); c.xb = 0; c.beta = 1; c.ca50 = c.sp + 0.518f * c.dur;
    } else cycMis += 1;
  }
  if (c.burning == 2) {                              // diesel: wait for auto-ignition
    float patm = c.p * 9.87e-6f;
    c.delay += dt / (3.45e-3f * f_exp(-1.02f * f_log(patm) + 2100.0f / f_max(c.T, 400.0f)));
    if (c.delay >= 1) {
      c.burning = 1; float dly = b - c.sp;
      c.mfb = f_min(c.mf, c.ma / fuelAFR); c.xb = 0; c.sp = b; c.beta = f_clamp(0.04f + dly * 0.022f, 0.04f, 0.6f);
      dWho = (int)(&c - cyl); dMain = 1; clat += c.clack * f_sqrt(c.beta * f_min(c.mfb * fuelAFR / f_max(c.ma, 1e-9f), 1.0f));      // what has evaporated meanwhile goes off all at once: the knock everyone knows a diesel by
      c.dur = 9; c.dur2 = (48 + 30 * c.mfb * fuelAFR / f_max(c.ma, 1e-9f)) * f_pow(f_max(omega * 9.5493f, 400) / 2500, 0.15f); c.ca50 = c.sp + c.dur2 * 0.35f;
    } else if (b > 50) { c.burning = 0; cycMis += 1; }
  }
  if (c.burning == 1) {
    float x = (b - c.sp) / c.dur, xb;
    if (diesel) {
      float x2 = (b - c.sp) / c.dur2;
      xb = c.beta * (1 - f_exp(-5 * x * x * x)) + (1 - c.beta) * (1 - f_exp(-5 * x2 * f_sqrt(f_max(x2, 0))));
      if (x2 >= 1.1f) { xb = 1; c.burning = 0; }
    } else {
      xb = 1 - f_exp(-5 * x * x * x);
      if (c.knocked) xb = f_min(1.0f, c.xb + (1 - c.xb) * dt / 0.00015f);
      if (x >= 1.1f) { xb = 1; c.burning = 0; }
    }
    float dx = xb - c.xb; if (dx < 0) dx = 0; c.xb = xb;
    float f = f_min(dx * c.mfb, c.mf);
    c.mf -= f; c.ma = f_max(c.ma - f * fuelAFR, 0.0f); c.mb += f * (1 + fuelAFR);
    c.U += f * fuelLHV * 0.955f * c.burnAdj;
  }
  // knock: Livengood-Wu integral on the unburned gas
  if (!diesel && b > -140 && b < 60 && (thrCmd > 0.03f || omega * 9.5493f > PV(idle) * 1.6f)) {      // it does not knock at idle
    if (b < -135) { c.pIvc = c.p; c.TIvc = c.T; }
    if (c.p > 1.2e6f && !c.knocked && (c.burning == 1 || !c.fired)) {
      float lp = f_log2(c.p / f_max(c.pIvc, 1e4f)), Tu = f_max(c.TIvc, 280.0f) * f_exp2(lp * 0.262f);
      float tau = 0.040f * f_exp(3.402f * f_log(fuelRON * 0.01f) - 1.7f * f_log(c.p * 9.87e-6f) + 3800.0f / Tu);
      c.ki += dt / tau;
      if (c.ki >= 1 && c.burning == 1 && c.xb < 0.9f) {
        c.knocked = 1; float sev = 1 - c.xb; cycKnock += sev; tick += sev * 6; knockRet = f_min(knockRet + 0.6f + 2.5f * sev, 22.0f);
      }
    }
  }

  // wall heat loss (Woschni)
  m = c.ma + c.mf + c.mb;
  if (!(m > 1e-9f)) { m = 1e-8f; c.ma = m; c.mf = c.mb = 0; c.U = m * cylE(400); }
  c.V = V1; c.U = f_max(c.U, m * 1.1e5f); c.T = f_min(cylT(c.U / m), 3600.0f);
  float pNew = m * R * c.T / V1;
  {
    if ((clk & 3) == 0 || c.heat <= 0) {
    float Sp = 2 * PV(stroke) * 1e-3f * omega / TAU;
    float w = (b > -180 && b < 140) ? 2.28f * Sp + (b > 0 && c.T > 1100 ? 0.0032f * (c.T - 1100) : 0.0f) : 6.18f * Sp;
    float lh = 0.8f * f_log2(pNew * 1e-3f + 1) - 0.55f * f_log2(c.T) + 0.8f * f_log2(w + 0.4f);
    float h = 4.2f * f_exp2(lh) * f_exp2(-0.2f * f_log2(PV(bore) * 1e-3f));
    float A = 2.3f * Ap + 4 * (V1 - Vc) / (PV(bore) * 1e-3f);
    c.heat = h * A; }
    float q = c.heat * (c.T - 450) * dt;
    c.U -= f_clamp(q, -0.02f * c.U, 0.02f * c.U);
  }
  dpSum += f_abs(pNew - c.p) > 0 ? (pNew - c.p) * c.clack : 0;
  c.p = pNew; if (c.p > c.pk) c.pk = c.p;

  // valve seating ticks
  if (c.prevB < 0 && b >= 0) {}
  // cycle bookkeeping at the end of the exhaust stroke
  if (b < c.prevB - 300) {
    cycAir += c.airCyc; cycFuel += c.fuelCyc; cycEgtE += c.egtE; cycEgtM += c.egtM; if (c.pk > cycPk) cycPk = c.pk;
    c.airCyc = c.fuelCyc = c.egtE = c.egtM = c.pk = 0; c.wCyc = c.w; c.w = 0;
  }
  c.prevB = b;
}

// ---------------------------------------------------------------- compressor and turbine

void boostStep(int l, float rampJ) {
  int forced = (int)(PV(forced) + 0.5f);
  Res& in = res[rBox]; Res& ch = res[rChg];
  float bt = PV(boostTop) > 0.01f ? f_lerp(PV(boost), PV(boostTop), f_clamp((omega * 9.5493f / PV(redline) - PV(boostFrom)) / f_max(1 - PV(boostFrom), 0.02f), 0, 1)) : PV(boost);
  float target = bt * 1e5f, over = ch.p - res[rAtm].p;
  if (forced == 2) {                                 // roots blower: fixed volume per turn
    float n = omega / TAU * PV(scRatio);
    float pr = f_max(ch.p / in.p, 1.0f), leak = 0.10f * (pr - 1);
    float md = f_max(n * PV(scDisp) * 1e-3f * in.p / (R * in.T) * (0.92f - leak), 0.0f);
    float bypass = f_max(f_step(target * 0.97f, target * 1.06f, over), thrCmd < 0.3f ? 0.96f * bovOpen : 0.0f); md *= 1 - bypass;
    float dT = in.T * (f_pow(pr, 0.2857f) - 1) / 0.58f;
    compM[0] = md; in.dm -= md; in.dE -= md * 1005 * in.T; ch.dm += md; ch.dE += md * 1005 * (in.T + dT * (1 - PV(icEff)));
    turboW[0] = omega * PV(scRatio);
    lastTorque -= md * 1005 * dT / f_max(omega, 20.0f);
    return;
  }
  float D = PV(compDia) * 1e-3f * (nLine == 2 && forced == 1 ? 0.76f : 1.0f);
  float w = forced == 3 ? omega * PV(scRatio) * 7.5f : turboW[l];
  if (forced == 3) turboW[l] = w;
  float U = 0.5f * w * D, r0 = in.p / (R * in.T), Ae = PI * 0.25f * D * D;
  float phi = compM[l] / (r0 * Ae * f_max(U, 15.0f));
  float psi = compressorPsi(f_clamp(phi, -0.25f, 0.6f), forced == 1 ? 1 - f_step(0.1f, 0.3f, thrEff) : 0), x = psi * U * U / (1005 * in.T);
  float pOut = in.p * f_pow(f_max(1 + x, 0.3f), 3.5f);
  float Ad = 0.35f * Ae * 2.2f, Ld = 0.9f;
  compM[l] += dt * Ad / Ld * (pOut - ch.p); compM[l] = f_clamp(compM[l], -0.35f * r0 * Ae * 340, 0.62f * r0 * Ae * 340);
  if (nLine == 2 && l == 1 && forced == 1 && PV(bov) < 0.5f && thrEff < 0.2f) { const float mid = 0.5f * (compM[0] + compM[1]) - compM[1], k = f_min(dt * 400, 0.5f); compM[1] += mid * k; compM[0] -= mid * k; }      // two turbos on one pipe choke together
  float md = compM[l], work = 0.84f * U * U * (1 - 0.75f * bovOpen);
  float dT = work / 1005;
  if (md > 0) { in.dm -= md; in.dE -= md * 1005 * in.T; ch.dm += md; ch.dE += md * 1005 * (in.T + dT * (1 - PV(icEff))); }
  else { in.dm -= md; in.dE -= md * 1005 * ch.T; ch.dm += md; ch.dE += md * 1005 * ch.T; }
  float Pc = f_abs(md) * work;
  if (forced == 3) {
    lastTorque -= Pc / f_max(omega, 20.0f);
    if (over > target) { float mv = orifice(4e-4f * f_step(target, target * 1.1f, over), ch.p, ch.T, res[rAtm].p, 300, 1.4f); ch.dm -= mv; ch.dE -= mv * 1005 * ch.T; }
    return;
  }
  // turbine between collector and downpipe
  Res &a = res[rColl[l]], &b = res[rTur[l]];
  float mt = orifice(turbA, a.p, a.T, b.p, b.T, 1.33f), Pt = 0;
  if (mt > 0) {
    float pr = a.p / b.p, ex = 1 - f_pow(1 / pr, 0.248f), is = 1157 * a.T * ex;
    float Dt = D * 0.95f, uc = 0.5f * w * Dt / f_sqrt(2 * is + 1);
    float eta = f_clamp(0.74f * (1 - (uc - 0.7f) * (uc - 0.7f) / 0.49f), 0.12f, 0.74f);
    Pt = mt * is * eta;
    a.dm -= mt; a.dE -= mt * 1157 * a.T; b.dm += mt; b.dE += mt * 1157 * a.T - Pt;
  } else moveGas(rColl[l], rTur[l], mt);
  // wastegate: proportional + integral on boost pressure
  // The actuator has mass and a hose: it sees the average boost, not every single pulse.
  wgSee[l] += (over - wgSee[l]) * dt * 45;
  float err = (wgSee[l] - target) / 1e5f;
  wgSlow[l] += (w - wgSlow[l]) * dt * 12;            // and the control unit watches how fast the turbo is gaining speed
  float gain = (w - wgSlow[l]) * 12 / (w + 200);
  if (err > -0.2f) wgInt[l] = f_clamp(wgInt[l] + err * dt * (rampJ < 1 ? 14.0f : 3.0f), -0.3f, 0.7f); else wgInt[l] *= 1 - dt * 4;
  float cmd = f_clamp(err * 2.5f + 1.2f * gain + 0.3f + wgInt[l], 0, 1); wgPos[l] += (cmd - wgPos[l]) * dt * 30;
  if (wgPos[l] > 0.001f) moveGas(rColl[l], rTur[l], orifice(turbA * 3.0f * wgPos[l], a.p, a.T, b.p, b.T, 1.33f));
  float J = PV(turboJ) * 1e-5f * rampJ, wn = f_max(w, 50.0f);
  turboW[l] = f_clamp(w + dt * (Pt * 0.96f - Pc) / (J * wn) - dt * w * 0.02f, 50.0f, 1100.0f / D);
}

// ---------------------------------------------------------------- the metal of a diesel
// What makes a diesel is not one knock per cylinder. Injectors, pump, valves, pistons and timing gears hit one another dozens of
// times in every cycle, always in the same order and never twice alike; the knocks of combustion stand only a little above them,
// and the block answers with all its weight. In recordings the quietest moment is still half as loud as the average.
#ifndef D_BEAT
#define D_BEAT 0.65f
#define D_NEAR 0.92f
#define D_HAM 7.0f
#endif
void dieselBuild() {
  static const float f[DM] = {92, 165, 290, 520, 780, 1150, 1600, 2250, 3200, 4600}, q[DM] = {2.4f, 2.2f, 1.9f, 2.4f, 3.0f, 3.6f, 4.2f, 4.6f, 4.8f, 4.8f};
  const float size = f_clamp(1.12f - 0.012f * ncyl * PV(bore) / 82, 0.8f, 1.15f);
  for (int i = 0; i < DM; i++) { dMode[i].set(f[i] * size, q[i], sr); dMode[i].z1 = dMode[i].z2 = 0; }
  Rng r; r.s = 977u + (unsigned)(ncyl * 131) + (unsigned)(PV(bore) * 7) + (unsigned)(PV(stroke) * 11);      // the same engine always has the same rattle
  dN = (int)f_min(12.0f * ncyl, (float)DC); const float gap = 720.0f / dN; dGap = 0.6f * gap; dJit = dPush = 0;
  for (int i = 0; i < dN; i++) { dAt[i] = (i + 0.15f + 0.7f * r.uni()) * gap; const float u = r.uni(); dHow[i] = 0.25f + 0.75f * u * u; dWhere[i] = r.uni(); }
  // the clunk: in an old diesel every cylinder is a hammer on the same anvil. The block rings for a hundredth of a second, with a voice that depends on which cylinder struck it,
  // and the order comes back the same at every cycle: that is the limp one recognizes. Pilot injection, in newer engines, files it down
  static const float kf[6] = {235, 410, 620, 980, 1560, 2500}, kt[6] = {0.013f, 0.011f, 0.0095f, 0.0072f, 0.005f, 0.0028f}, kg[6] = {0.7f, 0.85f, 1.0f, 0.9f, 0.6f, 0.34f};
  for (int m = 0; m < 6; m++) { const float w = TAU * kf[m] * size * (0.93f + 0.14f * r.uni()) * dt; dKs[m] = f_sinq(wrap(w)); dKc[m] = f_sinq(wrap(w + PI * 0.5f)); dKd[m] = f_exp(-dt / kt[m]); dKr[m] = dKi[m] = 0; }
  const int boss = (int)(r.uni() * ncyl * 0.999f); for (int i = 0; i < ncyl; i++) { float e = 0; for (int m = 0; m < 6; m++) { dKg[i][m] = kg[m] * (0.5f + r.uni()) * (r.uni() < 0.5f ? -1 : 1); e += dKg[i][m] * dKg[i][m] * kt[m]; } dKa[i] = (i == boss ? 1.3f : 0.85f + 0.25f * r.uni()) * 0.155f / f_sqrt(e); }      // other notes, nearly the same strength
  dClunk = (1 - 0.5f * tame) * (PV(cr) > 20.3f ? 0.8f : 1.0f); dLate = dLateT = 0; dWho = dLateW = 0;
  dK = 0; dBus[0] = dBus[1] = dHit[0] = dHit[1] = dBeat = dBlow = dRing = dTick = dSpan = 0;
}
float dieselVoice(float th, float push) {
  const float rr = omega * 9.5493f / 1000;
  // Recordings of eight diesels at idle, cars and lorries, agree: one hears a broad blow for every cylinder, ten thousandths of a second long and nearly always the same, full
  // between 200 and 1000 Hz and dull above 2 kHz. The small rattle only leans on those blows. When the engine picks up speed the blows run together and the rattle takes over.
  const float lull = f_step(1.9f, 1.05f, rr);
  if (th < dSpan - 360) dK = 0; dSpan = th;
  while (dK < dN && th >= dAt[dK] + dJit) {
    const float even = 0.6f * lull, g = dHow[dK] * (0.55f + 0.45f * even + 0.9f * (1 - even) * rng.uni()) * (0.42f + 0.46f * rr) * (1 - lull * (0.72f - 0.42f * f_min(dBeat, 1.0f))), w = dWhere[dK]; dJit = (rng.uni() - 0.5f) * dGap; dBus[0] += g * w; dBus[1] += g * (1 - w); if (w > 0.6f) dTick += g * 0.5f; dK++;
  }
  // combustion: a blow of half a thousandth of a second, on one side of the block or the other
  const float hit = clat * (1 - 0.6f * tame); dBlow += clat; clat = 0; const float ham = f_step(2.7f, 1.3f, rr) * dClunk;
  if (hit != 0 && dWho < ncyl) { const float a = f_sqrt(f_abs(hit) * (dMain ? 0.5f : 0.12f)) * ham * dKa[dWho]; for (int m = 0; m < 6; m++) dKi[m] += a * dKg[dWho][m]; if (dMain) dLate = a * 0.5f, dLateT = 0.0055f, dLateW = dWho; }
  if (dLateT > 0 && (dLateT -= dt) <= 0) for (int m = 0; m < 4; m++) dKi[m] -= dLate * dKg[dLateW][m];      // the piston that crosses the bore and lands on the other side
  float knock = 0; for (int m = 0; m < 6; m++) { const float a = dKr[m], b = dKi[m]; dKr[m] = (a * dKc[m] + b * dKs[m]) * dKd[m]; dKi[m] = (b * dKc[m] - a * dKs[m]) * dKd[m]; knock += dKr[m]; }
  { const float len = f_clamp(0.30f * 120 / f_max(rr * 1000 * ncyl, 300), 0.0045f, 0.014f), step = dBlow * f_min(dt * 900, 1.0f); dBlow -= step; dBeat += step - dBeat * f_min(dt / len, 0.5f); } if (hit != 0) { const float w = 0.25f + 0.5f * rng.uni(); const float h = hit * (1 - 0.55f * lull); dHit[0] += h * w; dHit[1] += h * (1 - w); }
  const float a = f_abs(dBus[0]) + f_abs(dBus[1]) + 2.2f * (dHit[0] + dHit[1]); dRing += (a - dRing) * f_min(dt * (a > dRing ? 2500 : 75), 1.0f);      // the bonnet, the road and the walls keep it alive for a moment
  const float puff = noise() * nzS * (dBeat + 0.16f - 0.06f * dClunk) * lull * D_BEAT * (1 - 0.45f * dClunk);
  const float x0 = puff + dBus[0] + 2.1f * dHit[0] + noise() * nzS * dRing * 0.30f, x1 = puff + dBus[1] + 2.1f * dHit[1] + noise() * nzS * dRing * 0.30f, x2 = x0 + dTick * noise();
  { const float kb = f_min(dt * (7000 - 4200 * lull), 0.9f), kh = f_min(dt * (3200 - 1500 * lull), 0.9f); dBus[0] -= dBus[0] * kb; dBus[1] -= dBus[1] * kb; dHit[0] -= dHit[0] * kh; dHit[1] -= dHit[1] * kh; } dTick -= dTick * f_min(dt * 5000, 0.9f);
  // the block: slow modes moved by the pressure itself, quick ones by the blows
  dPush += (push - dPush) * f_min(dt * TAU * 700, 1.0f); push = dPush;
  const float deep = (puff + (dHit[0] + dHit[1]) * lull * 0.5f) * 2.6f; float y = (dMode[0].run(push) * 1.0f + dMode[1].run(push + deep) * 1.8f + dMode[2].run(push + deep) * 1.9f) * 3.2f * (1 + 1.7f * f_clamp(1.7f - rr, 0, 1));      // at idle the engine shakes on its mounts
  static const float g[DM] = {0, 0, 0, 1.7f, 1.45f, 1.1f, 0.85f, 0.42f, 0.24f, 0.15f}; static const float dull[DM] = {1, 1, 1, 1.6f, 1.4f, 1.1f, 0.75f, 0.48f, 0.28f, 0.16f}; for (int i = 3; i < DM; i++) y += (1 + lull * (dull[i] - 1)) * dMode[i].run((i > 7 ? x2 : i & 1 ? x0 : x1) + (i < 5 ? push * 0.22f : 0.0f)) * g[i] * 9;
  return y + knock * D_HAM;
}

// ---------------------------------------------------------------- the voice of a turbo or a supercharger, on a channel of its own
// How much of a tone gets out through the wheel housing, the pipes and the air filter: little below 700 Hz, little above 8 kHz.
float outlet(float f) { const float a = f * f, b = a * a; return a / (a + 5e5f) / (1 + b / 4e15f) * (1 - f_step(0.33f, 0.43f, f / sr)); }
// Slow part, every sixteen samples: where the tones are and how strong.
void boostTune(int forced, int kind) {
  // It is mixed to be heard next to its own engine: it grows with it, but less than it, and stays for a moment when the engine goes quiet.
  const float lv = f_sqrt(lvSq); lvHold += (lv - lvHold) * f_min(16 * dt * (lv > lvHold ? 10.0f : 0.45f), 1.0f); const float boRef = f_pow(boBase, 0.25f) * f_pow(f_max(lvHold, 0.02f * boBase), 0.75f); boNow = boRef;
  const float over = res[rChg].p - res[rBox].p;
  if (kind < 4) {
    // Rotors. Every pocket that opens on the pressure side is filled backwards with a small crack; at hundreds a second they are a whine, stronger with
    // the boost. Three short lobes crack hard, four long twisted ones overlap and sing, a twin screw squeezes the air before it lets it go and screams,
    // a spiral has no lobes at all and hums.
    static const float K[4][6] = {{0.42f, 1.0f, 0.36f, 0.62f, 0.24f, 0.34f}, {0.62f, 1.0f, 0.30f, 0.34f, 0.10f, 0.12f}, {1.0f, 0.82f, 0.60f, 0.26f, 0.20f, 0.10f}, {1.0f, 0.70f, 0.55f, 0.30f, 0.18f, 0.10f}}; static const float teeth[4] = {3, 4, 4, 2}, loud[4] = {0.92f, 0.86f, 1.05f, 0.75f}, grit[4] = {0.62f, 0.34f, 0.26f, 0.30f};
    const float hz = turboW[0] / TAU, run = f_min(hz / boTop, 1.2f), push = f_clamp(over / f_max(PV(boost) * 1e5f, 2e4f), 0, 1.2f), least = kind == 2 ? 0.14f : 0.12f; boTooth = teeth[kind];
    const float a = boRef * run * f_sqrt(run) * (least + (1 - least) * push) * loud[kind] * (1 - f_min(1.25f * limSoft, 0.82f));      // on the limiter the engine shouts less: the whine must not stand out
    for (int i = 0; i < 6; i++) { const float f = hz * boTooth * (i + 1), h = f / (2700 - 1200 * f_min(limSoft, 1.0f)); boG[0][i] = a * K[kind][i] * outlet(f + 300) / (1 + h * h); }      // the higher the note, the less of it gets through the box and the filter: a whine, not a whistle
    boCr = a * grit[kind]; boF1[0] = f_min((900 + 1500 * run) * TAU * dt, 0.6f); boAir[0] = boRef * run * run * 0.17f * (0.25f + 0.75f * push); boF[0] = f_min((1100 + 1500 * run) * TAU * dt, 0.6f);
    return;
  }
  for (int l = 0; l < (forced == 1 ? nLine : 1); l++) {
    // A turbo is heard as air before it is heard as a note: a breath that swells while the pressure builds, in bands that belong to the pipes and hardly
    // move with the wheel. In the breath there is the note of the wheel itself, one turn after the other, blurred by the air that carries it: it is what
    // climbs while the turbo wakes up and sinks when it is left alone. Plain on one big old turbo, a veil on the small ones of today.
    const int belt = forced != 1; const float w = turboW[l] * (forced == 2 ? 7.5f : 1.0f) * (l ? 1.017f : 1.0f), hz = w / TAU, D = PV(compDia) * (nLine == 2 && !belt ? 0.76f : 1.0f), sz = f_clamp(f_sqrt(56 / D), 0.66f, 1.3f);
    const float tip = belt ? hz / (boTop * 7.5f) : w * D * 0.5e-3f / 430, up = f_min(tip, 1.3f), t2 = f_min(tip * tip, 1.5f) * boEven, m = forced == 2 ? compM[0] : boSlow[l], flow = f_clamp(f_abs(m) / boFlow, 0, 1.2f);
    boPush = belt ? 0.0f : f_step(5e3f, 2.5e4f, over) * (1 - f_step(0.15f, 0.4f, thrEff)) * (1 - f_step(0.3f, 0.6f, thrCmd));      // a wheel can only choke against pressure, behind a shut throttle, and not when it is the limiter that shuts it
    const float rate = belt ? 0.35f : (w - boW0[l]) * 7 / (w + 150); boW0[l] += (w - boW0[l]) * f_min(16 * dt * 7, 1.0f); const float eager = f_clamp(rate, 0, 1), tight = belt ? 0.0f : f_clamp(t2 - flow * 1.25f + 0.25f, 0, 1);      // eager: the wheel is gaining speed. tight: a lot of pressure for little air, the edge where a wheel starts to hiss
    const float pull = belt ? (0.35f + 0.65f * f_min(thrEff * 1.5f, 1.0f)) * (1 - f_min(1.25f * limSoft, 0.8f)) : 0.18f + 0.82f * f_max(f_step(0.1f, 0.5f, thrEff), 0.0f);
    boAir[l] = boRef * t2 * (0.10f + flow) * pull * TB_AIR * (belt ? 0.7f : diesel ? 0.36f : 1.0f) * (0.42f + 1.05f * eager); boHiss[l] = 0.10f + 0.55f * tight;
    boNg[l] = boRef * t2 * (belt ? pull : 0.25f + 0.75f * pull) * TB_AIR * (belt ? 1.0f : (diesel ? 0.30f : 0.40f) * (0.8f + 1.1f * f_step(58, 92, D)) * (0.55f + 0.95f * eager)) * outlet(hz) * boNk1; boNf[l] = f_min(f_clamp(hz, 300, 6500) * TAU * dt, 0.8f);
    boF1[l] = f_min((620 + 560 * up) * sz * TAU * dt, 0.5f); boF2[l] = f_min((1250 + 1000 * up) * sz * TAU * dt, 0.6f); boF3[l] = f_min((3300 + 2100 * up) * TAU * dt, 0.8f);
  }
}
float boostVoice(int forced) {
  const int kind = forced == 2 ? (int)(PV(scKind) + 0.5f) : 4;
  if ((clk & 15) == 0) boostTune(forced, kind);
  float out = 0; boLift = thrCmd > 0.4f ? 0.0f : boLift + dt; boTired = 1 / (1 + 6.5f * boLift * boLift);      // the longer the foot is off the pedal, the less there is left to hear
  if (kind < 4) {
        // air is never steady: two slow noises make every tone breathe, so it is a whine of air and not of a synthesizer
    const float nz = noise() * nzS; boN[0][0] += (nz - boN[0][0]) * boK; boN[0][1] += (noise() * nzS - boN[0][1]) * boK;
    // belt, gears and rotors never turn perfectly evenly, least of all while a limiter shakes the crankshaft: the note is a little blurred
    boPh[0] = wrap(boPh[0] + turboW[0] * boTooth * dt * (1 + (0.006f + 0.035f * limSoft) * f_clamp(boN[0][1] * boNk, -2.5f, 2.5f)));
    const float s1 = f_sinq(boPh[0]), c1 = f_sinq(wrap(boPh[0] + PI * 0.5f)), n0 = boN[0][0] * boNk, n1 = boN[0][1] * boNk, *g = boG[0], e = 0.80f + 0.36f * n0, q = 0.24f * n1;
    float s = s1, c = c1, t = 0; for (int i = 0; i < 6; i++) { t += g[i] * (e * s + q * c); const float z = s * c1 + c * s1; c = c * c1 - s * s1; s = z; }
    // the cracks themselves: a puff of noise each time a pocket opens. And the engine gulps from the same box, so everything pulses with it
    const float pop = f_max(s1 * c1 * 2, 0.0f), puff = boY[0].bp(nz, boF1[0], 0.55f) * pop * pop * boCr * 1.6f, air = boW[0].bp(nz, boF[0], 0.9f) * boAir[0]; boGulp += ((res[rChg].p - res[rBox].p) - boGulp) * f_min(dt * 60, 1.0f);
    const float beat = f_clamp(1 + 2.2f * ((res[rChg].p - res[rBox].p) - boGulp) / f_max(PV(boost) * 1e5f, 2e4f), 0.55f, 1.45f);
    boSoft[0] += ((t + puff) * beat + air - boSoft[0]) * boSk; out = boSoft[0];
  } else for (int l = 0; l < (forced == 1 ? nLine : 1); l++) {
    const float nz = noise() * nzS; boSlow[l] += (compM[l] - boSlow[l]) * f_min(dt * 9, 1.0f);
    const float rush = boW[l].bp(nz, boF1[l], 0.75f) * 0.85f + boY[l].bp(nz, boF2[l], 0.6f) * 0.62f + boZ[l].bp(nz, boF3[l], 0.9f) * boHiss[l]; boSoft[l] += (rush - boSoft[l]) * boSk; boLp[l] += (boSoft[l] - boLp[l]) * boSk;
    const float beat = forced == 2 ? 1.0f : 0.55f + 0.45f * f_clamp(compM[l] / (f_abs(boSlow[l]) + 1e-4f), 0, 2);      // the engine drinks in gulps, and the air sings with them
    out += (boLp[l] * boAir[l] + boV[l].bp(nz, boNf[l], 0.085f) * boNg[l] * 0.051f) * beat;
  }
  // Lifting off. For an instant the throttle is shut and the valve is not open yet: the air turns back through the wheel, "st". Then the valve lets go and
  // the pipe empties into the air box, "u", while the wheel chokes once or twice more, softer and softer. Vented to the air the pipe is all one hears, a
  // sneeze that sinks as the pressure falls. A diesel has no throttle to slam and no valve: only the breath of the pipes going slack.
  const float slack = diesel && forced == 1 && thrCmd < 0.1f ? f_clamp((res[rChg].p - res[rBox].p) * 1e-5f - 0.05f, 0, 1.2f) * 0.5f * boTired : 0, jet = forced == 2 ? (thrCmd < 0.3f ? 0.45f * bovOpen * f_clamp((res[rChg].p - res[rBox].p) * 1e-5f, 0, 1) : 0) : f_max(bovJet, slack), vent = PV(bov) > 1.5f && !diesel && forced != 2;
  // No valve at all, as on the old ones: the pressure has no way out but back through the wheel. It chokes, breathes, chokes again: stu-tu-tu-tu, each gulp
  // softer and lower than the one before and a little later, until the wheel has no more to give.
  const int bare = forced == 1 && !diesel && PV(bov) < 0.5f; const float held = bare && thrCmd < 0.4f ? f_clamp(((res[rChg].p - res[rBox].p) * 1e-5f - 0.04f) / f_max(0.8f * PV(boost), 0.2f), 0, 1) : 0;
  if (bare && held > 0.15f && boPush > 0.5f && boLift < 0.2f && chN == 0 && chWait <= 0) { chE = 0.45f + 0.6f * held; chN = 1; chT = 0.066f; chWait = 0.25f; bovHit = held; }
  if (jet > bovPk + 0.02f && bovPk < 0.15f && jet > 0.06f && chWait <= 0 && !diesel && forced != 2) { chE = f_min(0.35f + 0.75f * jet, 1.1f); chN = 1; chT = 0.072f + 0.006f * noise(); chWait = 0.25f; bovHit = f_min(jet * 1.4f, 1.0f); }
  if (chN == 1 && chWait > 0.215f) chE = f_max(chE, f_min(0.35f + 0.75f * jet, 1.1f));      // still opening
  chWait -= dt; bovHit -= bovHit * f_min(dt * 48, 1.0f);
  if (chN > 0) {
    chT -= dt; if (chT <= 0) { static const float after[5] = {0.74f, 0.54f, 0.37f, 0.23f, 0.12f}; if (bare) { if (chN > 11 || held < 0.06f) chN = 0; else { chE = f_max(chE, (0.40f + 0.6f * held) * f_exp(-0.17f * chN) * (1 + 0.12f * noise())); chT = (0.064f + 0.0055f * chN) * (1 + 0.06f * noise()); chN++; } } else if (chN > 5 || jet < 0.03f) chN = 0; else { chE = f_max(chE, after[chN - 1] * f_min(0.42f + jet, 1.0f) * (1 + 0.25f * noise())); chT = (0.070f + 0.008f * chN) * (1 + 0.07f * noise()); chN++; } }
  }
  chE -= chE * f_min(dt * 52, 1.0f); chA += (chE - chA) * f_min(dt * 700, 1.0f); bovPk += (jet - bovPk) * f_min(dt * (jet > bovPk ? 420.0f : diesel ? 9.0f : 26.0f), 1.0f);
  if (chA > 1e-3f || bovPk > 1e-3f) {
    const float nz = noise() * nzS; if (chA > 1e-3f) chuff(chA, f_min(chA, 1.1f), boNow * (bare ? 1.9f : vent ? 1.6f : 1.4f), nz, out);
    // what goes on flowing through the valve
    const float e = f_min(bovPk, 1.4f), es = f_sqrt(e), j = bovA.bp(nz, f_min((vent ? 620 + 900 * es : 420 + 420 * es) * TAU * dt, 0.6f), 0.55f) + bovB.bp(nz, f_min((vent ? 1500 + 2500 * es : 1000 + 900 * es) * TAU * dt, 0.7f), 0.5f) * (vent ? 0.35f + 0.75f * es : 0.5f);
    bovLp += (j - bovLp) * (1 - f_exp(-dt * TAU * (vent ? 2900 + 6000 * es : 2500))); bovN += (noise() * nzS - bovN) * f_min(dt * 260, 1.0f);
    out += boNow * bovLp * es * (vent ? boTired : 1.0f) * (1 + f_clamp(bovN * 5, -0.35f, 0.35f)) * (diesel ? 0.30f : forced == 2 ? 0.50f : vent ? 2.0f : 0.26f);
  }
  // An impeller driven by the crank never slows down when the gas is shut: the plates close, the air it goes on pushing finds a wall, and a relief valve lets it out in quick gulps. It is the chirp of the
  // Kawasaki H2: one or two at every change of gear, a whole flock when the rider shuts the gas at high revs, each lower and softer than the one before.
  if (kind == 4 && forced == 2 && PV(bov) < 0.5f) {
    const float rev = f_clamp((omega * 9.5493f / PV(redline) - 0.28f) * 1.9f, 0, 1); hcWas += (thrCmd - hcWas) * f_min(dt * 9, 1.0f); hcW -= dt; const int lift = thrCmd < 0.3f && hcWas > 0.34f, step = curGear != wantGear && hcGear != wantGear && syncTo > 0 && wantGear && curGear;
    if (rev > 0.02f && hcW <= 0 && (lift || step)) { hcN = lift ? 3 + (int)(rev * 5.5f) : 2; hcT = 0; hcF = 1; if (lift) { hcW = 0.16f; hcWas = f_min(hcWas, 0.3f); } } hcGear = wantGear;
    if (hcN > 0 && (hcT -= dt) <= 0) { hcE = (0.5f + 1.05f * rev) * hcF; hcT = (0.044f + 0.012f * (1 - hcF)) * (1 + 0.08f * noise()); hcF *= 0.84f; hcN--; if (thrCmd > 0.6f && hcN > 1) hcN = 1; }
    hcLp += (hcE - hcLp) * f_min(dt * 900, 1.0f); hcE -= hcE * f_min(dt * 62, 1.0f);
    if (hcLp > 1e-3f) {      // each one falls in pitch while it dies: "tchu"
      const float nz = noise() * nzS, d = f_min(hcLp / (0.35f + 0.75f * rev + 1e-3f) / (hcF + 0.16f), 1.0f), f0 = (1050 + 900 * rev) * (0.62f + 0.55f * d) * (0.80f + 0.2f * hcF);
      out += boNow * 2.6f * hcLp * (hcV[0].bp(nz, f_min(TAU * f0 * dt, 0.7f), 0.11f) * 0.62f + hcV[1].bp(nz, f_min(TAU * f0 * 1.9f * dt, 0.8f), 0.30f) * 0.34f + hcV[2].bp(nz, TAU * 430 * dt, 0.35f) * 0.55f);
    }
  }
  return out * PV(turboVol) * boSr;
}
// One gulp of air going the wrong way. a: how loud right now, x: how hard. It starts sharp and closes like a mouth: hiss on top, the bark of the choking wheel
// a little under its own turning speed, and the hollow note of the air box below, which is the last to go.
void chuff(float a, float x, float g, float nz, float& out) {
  const float D = PV(compDia) * (nLine == 2 ? 0.76f : 1.0f), sz = f_clamp(f_sqrt(56 / D), 0.66f, 1.3f), xs = f_sqrt(x), hz = f_clamp(turboW[0] / TAU * 0.9f, 500, 3600);
  const float body = chF[0].bp(nz, f_min((300 + 260 * xs) * sz * TAU * dt, 0.4f), 0.20f) * 0.50f, bark = chF[1].bp(nz, f_min(hz * (0.55f + 0.40f * xs) * TAU * dt, 0.7f), 0.13f) * 0.34f, mid = chF[2].bp(nz, f_min((600 + 1500 * xs) * sz * TAU * dt, 0.7f), 0.45f) * 1.05f;
  const float top = chF[3].bp(nz, f_min((2600 + 2200 * xs) * TAU * dt, 0.8f), 0.8f) * 0.34f * x;
  chLp += ((body + bark + mid + top) - chLp) * (1 - f_exp(-dt * TAU * (1300 + 6500 * x))); out += g * (chLp * a + bovHit * bovT.bp(nz, f_min(180 * sz * TAU * dt, 0.3f), 0.5f) * 0.9f);
}

// ---------------------------------------------------------------- controls
void control() {
  { Res& a = res[rAtm]; a.p = PV(ambP) * 1e5f; a.T = PV(ambT); }                 // the weather can change while you drive
  float rpm = omega * 9.5493f, red = PV(redline);
  float cmd = f_clamp(PV(throttle), 0, 1);
  // After a change of gear the engine meets the new speed by itself, or the clutch would have to do it all: a blip on the way down, no spark on the way up
  const int box = PV(shiftDn) > 0 && syncTo < 0 && !(PV(seamless) > 0.5f) ? (PV(shiftDn) > 120 ? 2 : 0) : (int)(PV(shiftKind) + 0.5f), two = PV(seamless) > 0.5f; const float whole = f_max(shiftLen, 0.03f), phase = f_clamp(shiftT / whole, 0, 1);      // phase: 1 as the change begins, 0 when it is over
  if (syncT > 0 && !blip) { syncT -= cdt; const float gap = omega - drvW; if ((shiftT <= 0.02f && syncTo * gap <= 0.012f * f_abs(drvW)) || drvW < PV(idle) * 0.1047f) syncT = f_min(syncT, 0.03f); }
  const int meet = (int)(PV(mode) + 0.5f) == 4 && (syncT > 0.03f || shiftT > 0.02f) ? syncTo : 0;
  // how it is done depends on the gearbox. 0: two clutches or a robot, spark off and on again. 1: automatic with a converter, less gas and never a pause.
  // 2: by hand, the foot comes off the gas, waits for the lever and goes down again
  // The blip on the way down. The clutch is open, a stab of gas throws the revs a little past the new gear, the gas shuts and the clutch closes while they fall onto it:
  // that peak and the crackle after it are what one hears. A lever takes its time first (clutch, neutral, gas), a robot or a bike does it at once, an automatic hardly overshoots.
  if (blip) {
    const int oil = PV(fuel) > 1.5f && PV(fuel) < 2.5f; const float foot = cmd, up = f_max(omega - blipW, 0) / f_max(cdt, 1e-5f); blipW = omega; blipRise += (up - blipRise) * f_min(cdt * 60, 1.0f); blipT += cdt;
    const float over = foot > 0.3f ? 0.0f : oil ? 0.02f : box == 2 ? 0.075f : box == 1 ? 0.02f : 0.055f, to = f_min(drvW * (1 + over), red * 0.1047198f * 1.01f);
    const int ready = blipT > 0.035f && (box != 2 || phase < 0.62f);
    if (blip == 1) {
      if (ready && omega + blipRise * 0.022f >= to) blip = 2; else cmd = ready ? f_max(cmd, box == 1 ? 0.55f : oil ? 0.7f : 1.0f) : box == 2 ? 0 : cmd;
      if (blipT > whole + 0.45f || drvW < PV(idle) * 0.1047f * 1.1f) blip = 0;
    }
    if (blip == 2) {                                              // braking hard the wheels may slow down faster than the engine: it does not wait for them forever
      blipF += cdt; cmd = foot < 0.3f ? 0 : f_min(cmd, 0.25f); if (shiftT <= 0.03f && (omega < drvW * 1.022f || blipF > (box == 2 ? 0.13f : 0.07f))) blip = 0;
    }
    if (!blip) syncT = f_min(syncT, 0.03f);
  }
  if (meet > 0 && shiftT > 0 && box == 1) cmd *= 0.62f;
  if (meet > 0 && shiftT > 0 && box == 2) { cmd *= phase > 0.28f ? 0.0f : 1 - phase / 0.28f; if (omega < drvW) cmd = f_max(cmd, 0.15f); }
  if (meet > 0 && box == 2 && phase < 0.28f && omega > drvW * 1.08f) cmd *= 0.25f;      // and does not give gas before the revs are down

  if (shiftT > 0) { shiftT -= cdt; }
  // Traction control, as the control unit of the engine does it. The car says how much torque the tyre can take, and only the engine knows quickly enough what it is giving: the plates
  // close until the two agree, and sparks are skipped for what the plates are too slow to do. tcBite: on racing bikes a part is always done with the sparks, one in so many, and that is the stutter one hears.
  tcAct = 0; const float most = f_max(Vd * ncyl * 1e3f * 60, 5);
  if ((int)(PV(mode) + 0.5f) == 4 && PV(torqueMax) > 0) {
    tcLim += (PV(torqueMax) - tcLim) * f_min(cdt * (tcLim > 0 ? 45.0f : 1e6f), 1.0f); const int off = lockF < 0.5f && PV(slipRpm) > 0 && drvW < PV(slipRpm) * 0.1047f;
    const float allow = f_max(tcLim * (off ? 1 + 1.5f * f_clamp((PV(slipRpm) - rpm - 8 * f_max(rpm - rpmS, 0)) / PV(slipRpm) * 0.9f, -0.9f, 1) : 1), most * 0.05f), e = (TV(torque) - allow) / f_max(allow, most * 0.25f);
    if (cmd > 0.05f && shiftT <= 0 && !blip && meet <= 0) { tcG = f_clamp(tcG * f_exp(-f_clamp(e, -0.5f, 1.0f) * cdt * f_min(13.0f, rpm * 0.004f)), 0.05f, 1.0f); tcAct = f_clamp((cmd - tcG) * 3, 0, 1); }
    else if (cmd <= 0.05f) tcG += (1 - tcG) * f_min(cdt * 1.5f, 1.0f);
    cmd = f_min(cmd, f_min(tcG * (1 + 0.30f * PV(tcBite) * tcAct), 1.0f)); tcAct *= PV(tcBite) < 0.5f ? 0 : 0.20f * PV(tcBite); 
    // a road engine is not made to misfire on purpose: there the spark only comes later, which takes torque away without a sound, and explosions are left out only when everything else is too slow
    const int road = PV(tcBite) < 0.5f; const float late = road && cmd > 0.05f && tcG < 0.999f ? f_clamp(e * 26, 0, 16) : 0; tcRet += (late - tcRet) * f_min(cdt * 30, 1.0f);
    if (e > (road ? 1.1f : 0.25f) && !off && tcG < 0.999f) tcAct = f_max(tcAct, f_min((e - (road ? 1.1f : 0.25f)) * 0.9f, 0.5f));
  } else { tcG = 1; tcLim = 0; tcRet = 0; }
  thrCmd += (cmd - thrCmd) * cdt * 45;
  // rev limiter. The car can ask for a lower one: launch control, pit lane, an engine that must be spared
  if ((int)(PV(mode) + 0.5f) == 4 && PV(revLimit) > PV(idle)) red = f_min(red, PV(revLimit));
  // The soft one takes away air (or diesel fuel) and holds the speed, skipping a spark only if that is not enough. The others beat time: all sparks off for half a beat,
  // then on again but late, so that the engine shouts without gaining speed. How late is learnt from beat to beat.
  if ((int)(PV(mode) + 0.5f) == 2) { cut = limOn = 0; limRet = limSkip = 0; }
  else if (PV(limiter) < 0.5f) {
    const float e = (rpm - red + 0.004f * red) / red; cut = 0; limRet = 0; limOn = rpm > red;
    if (rpm < red * 0.94f) limThr = 1; else limThr = f_clamp(limThr - f_clamp(e * 30, -1.0f, 3.0f) * cdt * 5, (int)(PV(mode) + 0.5f) == 3 ? 0.6f : 0.05f, 1.0f);
    limSkip = diesel ? f_clamp(1 - limThr + e * 14, 0, 1) : f_clamp((e - 0.008f) * 50, 0, 1);
  }
  else {
    const float half = 0.5f / f_clamp(PV(limHz), 5, 40), band = 0.007f * red; const int held = (int)(PV(mode) + 0.5f) == 3; limSkip = 0; limT += cdt;      // held: the game decides the speed, only the beat is ours
    if (!limOn) { limRet = f_max(0, limRet - cdt * 60); if (rpm > red) { cut = limOn = 1; limT = 0; } }
    else if (cut) { if (limT > half && (held || rpm < red + band * 0.6f)) { cut = 0; limT = 0; limBang = PV(limiter) > 1.5f || rng.uni() < 0.3f * f_max(PV(pops) - 0.3f, 0) ? 1 : 0; } }
    else if ((rpm > red + band && !held) || (limT > half && rpm > red - band * 1.3f)) { limRet = f_clamp(limRet + 9 * f_clamp((half - limT) / half, -1, 1), 0, 26); cut = 1; limT = 0; }
    else if (rpm < red - band * 5 || thrCmd < 0.1f) limOn = 0;
  }
  // On the limiter the burns come late and hard, one after the other: sharp enough to hurt. An ear or a microphone rounds them off, and so does this (see calm).
  { const float want = (int)(PV(mode) + 0.5f) != 2 && (limOn || cut || limSkip > 0.02f || (PV(limiter) < 0.5f && limThr < 0.9f)) ? 0.55f + 0.25f * limRet / 26 : 0.0f; limSoft += (want - limSoft) * f_min(cdt * (want > limSoft ? 40.0f : 5.0f), 1.0f); if (limSoft < 1e-4f) limSoft = 0; }
  // a plate that is almost shut chops the air into square bites. It sits at the bottom of a trumpet, though, and little of their edges gets out of it
  plateK = 1 - f_exp(-TAU * 1400 / (1.0001f - f_clamp(thrEff, 0, 1)) * dt);
  // traction control: the car asks for less torque right now, and the quickest way is to skip some of the explosions
  if ((int)(PV(mode) + 0.5f) == 4 && PV(torqueCut) > limSkip) { limSkip = f_min(PV(torqueCut), 1); if (rng.uni() < cdt * 3 * f_max(PV(pops) - 0.6f, 0)) limBang = 1; }      // a factory engine hardly ever bangs when its sparks are skipped
  if (tcAct > limSkip && !cut) { limSkip = tcAct; if (rng.uni() < cdt * 1.5f * f_max(PV(pops) - 0.6f, 0)) limBang = 1; }
  int cutNow = cut; if (box == 0 && meet > 0 && (two ? omega > drvW * 1.03f : omega > drvW * 0.985f || shiftT > whole * 0.8f)) cutNow = 1;
  // the fuel of the bangs that were skipped is waiting in the hot pipes: as the spark comes back it goes off, once. With a free exhaust that is the crack of a fast change
  if (cutNow && box == 0 && meet > 0) shiftCut = 1; else if (shiftCut) { shiftCut = 0; if (!diesel && PV(pops) > 0.35f && thrCmd > 0.2f && rng.uni() < (PV(pops) - 0.35f) * (two ? 0.25f : 0.7f) + PV(kick)) limBang = 1; if (!diesel && PV(kick) > 0.3f && thrCmd > 0.35f) kickT = 0.05f; }
  if (blip == 2 && !diesel && (omega > drvW * 1.085f || rpm > PV(redline) * 1.005f)) cutNow = 1;       // a light engine would fly past: no more sparks
  if (box == 2 && meet > 0 && phase > 0.3f && rpm > PV(redline) * 0.9f) cutNow = 1;                 // the foot lifts a moment before the clutch goes down: no flare at the top
  // closed throttle at speed: the injectors stop, unless the owner likes pops
  if (thrCmd > 0.02f || rpm < PV(idle) * 1.6f + 250) overrun = 0;
  else if (rpm > PV(idle) * 2.0f + 500) overrun = 1;
  // a sporty map keeps some fuel and drops some sparks just after lifting off: that is what crackles
  if (thrCmd > 0.35f && rpm > PV(idle) * 2) popWin = 0.9f * f_max(PV(pops) - 0.3f, 0); else if (thrCmd < 0.1f && popWin > 0) popWin -= cdt;
  int over = overrun && PV(fuelCut) > 0.5f && popWin <= 0;
  cutFuel = over;
  if (over) cutNow = 1;
  if (PV(ignition) < 0.5f || asleep) cutFuel = 1;
  diesel = PV(fuel) > 1.5f && PV(fuel) < 2.5f;
  if (diesel && cutNow) cutFuel = 1;
  // idle: a model of the air the engine needs, a slow integrator around it, and the spark for quick corrections
  float idl = PV(idle); rpmF += (rpm - rpmF) * f_min(cdt * f_max(rpm, 200.0f) / 120 * (rpm < rpmF ? 3.0f : 1.6f), 1.0f);
  if (diesel) {
    if (thrCmd < 0.03f && running) {
      float e = (idl - rpm) / idl;
      if (rpm < idl * 2) idleInt = f_clamp(idleInt + e * cdt * 0.5f, 0.03f, 0.6f);
      idleAir = f_clamp(idleInt + e * 0.5f, 0.0f, 0.8f);
    } else idleAir = running ? idleInt * 0.5f : 0.5f;
  } else {
    float total = PV(itb) > 0.5f ? idleArea : thrA;
    float need = Vd * ncyl * idl / 120 * 1.2f * 0.42f * f_clamp(PV(friction), 0.5f, 2.0f) / 239.0f / total;
    float ov = 0.5f * (PV(inDur) + PV(exDur)) - PV(inCtr) - PV(exCtr);            // wild cams trap more burnt gas: they need more air
    need *= 1 + 0.022f * f_clamp(ov + 12, 0.0f, 80.0f);
    float off = (idl - rpmF) / idl;
    upT = running ? upT + cdt : 0;                // just started: quicker to find how much air this engine wants, or it would race for seconds
    if ((int)(PV(mode) + 0.5f) == 2 || (int)(PV(mode) + 0.5f) == 3) idleInt *= 1 - cdt; else if (thrCmd < 0.03f && running && !(overrun && PV(fuelCut) > 0.5f)) idleInt = f_clamp(idleInt + f_clamp(off, -0.5f, 0.5f) * cdt * (off > 0 || upT < 5 || rpmF > 1.5f * idl ? 1.6f : 0.5f), -0.78f, 2.0f);
    float e = running ? f_clamp((idl - rpmF) / idl, -0.4f, 0.5f) : 0.6f, x = rpmF / idl;
    float dash = 1 + 0.6f * f_clamp(x - 1, 0.0f, 2.0f) * f_step(1.7f, 2.8f, x);        // follows the speed down, like a dashpot
    idleAir = need * f_max(0.12f, 1 + idleInt + e * 1.5f - f_clamp((rpm - rpmF) / idl, -0.4f, 0.4f) + (e > 0.12f ? (e - 0.12f) * 2.5f : 0.0f)) * dash;
    idleAir *= 1 - f_step(0.02f, 0.2f, thrCmd);
  }
  float open = thrCmd < 0.001f ? 0 : 0.988f * f_pow(thrCmd, 2.0f) + 0.012f * f_step(0, 0.06f, thrCmd);
  if (diesel) open = 1;
  thrTo = f_min(open + (diesel ? 0 : idleAir), 1.0f);
  if (cmd > 0.98f && thrCmd > 0.97f) thrTo = 1.0f;
  if (limRet > 0 && PV(limiter) < 1.5f && !diesel) thrTo *= 1 - 0.022f * limRet;
  if (cut && !diesel && PV(forced) < 0.5f) thrTo *= 0.35f;                                                 // no sparks, no air: the pause between two beats is a real pause
  if (PV(limiter) < 0.5f && !diesel && rpm > red * 0.94f) thrTo *= f_clamp(limThr - 9 * (rpm - red) / red, 0.03f, 1.0f);      // the pedal is electronic: it helps the spark hold the speed
  // mixture
  float full = f_step(0.62f, 0.95f, thrCmd);
  curLam = f_lerp(f_lerp(PV(lamIdle), PV(lamPart), f_step(0.01f, 0.15f, thrCmd)), PV(lamFull), full);
  if (!running) curLam *= 0.85f;
  float mapR = f_clamp(TV(map), 0.25f, 3.0f);
  curBurnBase = 50 * PV(burnRate) * fuelBurn * f_pow(f_max(rpm, 300.0f) / 3000, 0.24f) * f_pow(PV(bore) / 86, 0.45f) * f_pow(mapR, -0.12f);
  curSp = (float)cutNow;
  // cam phasing and lift switch
  vvNow = PV(vvt) * f_step(PV(vvtLo) * 0.5f, PV(vvtLo), rpm) * (1 - f_step(PV(vvtHi), PV(redline), rpm)) * f_step(0.05f, 0.4f, thrCmd);
  vkNow = PV(vvl) > 0.5f && rpm > PV(vvlRpm);
}

float noise() { return rng.bi(); }
#ifndef ST_DIP
#define ST_DIP 0.27f       // how far a piston pulls the starter down
#define ST_TOOTH 0.40f     // how much the teeth speak when they push
#endif
// Cranking. What one hears first is the engine, not the starter: turned over against its own compression it goes dug, dug, dug, lower and louder each time a piston has to be pushed over the top. Recordings of a Renault,
// a VW Polo and a Yamaha show ten or more decibels between a compression and the gap after it. The gears hum behind, and two short soft strikes of the pinion mark every piston, just before the top and just after it
// Before it the solenoid slams the pinion in, by far the loudest sound of all; when the key is let go the motor runs down by itself
float stCv, stOv;
float starterVoice() {
  const int kd = (int)f_clamp(PV(stKind) + 0.5f, 0, 5), want = PV(starter) > 0.5f && PV(evKw) < 0.5f, ig = PV(ignition) > 0.5f; float y = 0;
  if (ig != igOn) { igOn = ig; if (!running) { if (ig && !want) { prT = kd == 3 ? 2.8f : 2.0f; prC = 0.055f; } stK = 0.13f * PV(prime); } if (!ig) prT = prC = 0; }
  if (prC > 0 && (prC -= dt) <= 0) stK = 0.08f * PV(prime);      // the relay of the pump, a moment after the main one
  if (want != stOn) { stOn = want; stT = 0; stKT = want ? (kd == 3 ? 0.002f : 0.006f) : kd == 2 ? 0.16f : 0.07f; }
  if (stKT > 0 && (stKT -= dt) <= 0 && kd && kd != 4) { static const float A[6] = {0, 1.9f, 2.2f, 1.0f, 0, 1.3f}; stK = A[kd] * PV(stVol) * (stOn ? 1.0f : 0.16f); clT[2] = dt; clA[2] = -0.55f * stK; }
  if (want) { stT += dt; prT = 0; }
  const float free = kd == 2 ? 24.0f : kd == 3 ? 42.0f : kd == 5 ? 46.0f : kd == 4 ? 55.0f : 29.0f;
  if (want || stW > 0.4f || stK > 1e-4f || stM > 0.01f) {
    const float to = !want ? 0 : stT < 0.035f ? free * 0.4f : omega > free ? free : omega; stW += (to - stW) * f_min(dt * (want ? (omega > free ? 9.0f : 90.0f) : 9.0f), 1.0f);
    stM += ((want ? 1.0f : 0) - stM) * f_min(dt * (want ? 30.0f : 5.0f), 1.0f);
    //                                ring teeth  rest  knocks  grinding  pinion teeth  turns of the motor for one of the pinion  its growl  brushes
    static const float R[6][8] = {{1, 0, 0, 0, 1, 1, 0, 0}, {128, 0.10f, 1.0f, 1.0f, 10, 4.4f, 0.07f, 0.30f}, {142, 0.16f, 1.25f, 1.25f, 9, 1, 0.09f, 0.10f}, {112, 0.10f, 0.95f, 0.75f, 11, 3.2f, 0.08f, 0.20f}, {60, 0.3f, 0.06f, 0.16f, 14, 2, 0.20f, 0.05f}, {120, 0.25f, 0.9f, 1.1f, 9, 3.0f, 0.25f, 0.35f}};
    static const float F[6][5] = {{240, 400, 800, 1600, 3000}, {235, 410, 830, 1650, 3300}, {190, 375, 780, 1190, 2700}, {320, 620, 1010, 1900, 3200}, {200, 400, 700, 1300, 2400}, {260, 450, 900, 1900, 3600}};
    const float* r = R[kd]; const float* f = F[kd];
    // how hard the pistons push back right now
    const float comp = want && omega < free * 1.3f ? f_clamp(stC, 0, 1.25f) : want ? 0.10f : 0.12f * f_min(stW / 12, 1); stA += ((stT < 0.03f && want ? 0.1f : r[1] + (1 - r[1]) * comp) * (want ? 1.0f : comp * 1.4f) - stA) * f_min(dt * 110, 1.0f);
    // a tooth comes round: late or early, hard or soft
    const float w = f_max(stW, 0), was = stP[0]; stP[0] += w * r[0] * dt * (1 + stJ); int knock = 0; if (stP[0] >= TAU) { stP[0] = wrap(stP[0]); stJ = 0.24f * noise(); stG = 0.45f + 1.1f * rng.uni(); knock = was > 0; }
    const float ph = stP[0] * (1 / TAU), q = noise() * nzS; if (knock) stL = 1; stL *= 1 - f_min(dt * 1900, 0.9f);
    stP[2] = wrap(stP[2] + w * dt); stP[3] = wrap(stP[3] + w * r[0] / r[4] * dt); stP[1] = wrap(stP[1] + f_max(w, want ? 0 : free * stM * stM) * r[0] / r[4] * r[5] * dt);
    const float true_ = (1 + 0.30f * f_sinq(stP[2])) * (1 + 0.45f * f_sinq(stP[3]));
    const float ex = (r[2] * (1.5f * stL * (1 + 1.1f * q) - 0.35f * (1 - ph)) * stG + r[3] * q * (0.30f + 0.55f * (1 - ph) * stG)) * true_ * stA;
    const float gr = f_sinq(stP[1]), growl = r[6] * stM * (gr + 0.8f * gr * gr * gr + 0.5f * f_abs(f_sinq(wrap(2 * stP[1] + 1))) - 0.3f) * true_ * (want ? 0.35f + 0.65f * f_min(stA * 1.5f, 1) : 0.45f);
    stK *= 1 - f_min(dt * 95, 1.0f); const float kn = q * stK * 9.0f; static const float G[5] = {0.70f, 1.0f, 1.05f, 1.15f, 0.85f}, D[5] = {0.55f, 0.34f, 0.36f, 0.45f, 0.70f};
    // the two strikes of every compression
    if (want && kd != 4 && omega < free * 1.15f) for (int i = 0; i < ncyl; i++) { float a = (float)theta - cyl[i].offs; while (a > 360) a -= 720; while (a <= -360) a += 720; const float d = omega * dt * 57.29578f, hard = 0.75f + 0.5f * rng.uni(); if (kd != 3 && a >= -26 && a - d < -26) stF[0] = hard; static const float V[7] = {1.0f, 0.80f, 1.14f, 0.90f, 1.20f, 0.76f, 1.06f}; if (a >= -70 && a - d < -70) stCv = V[i % 7]; if (a >= (kd == 3 ? -6.0f : 9.0f) && a - d < (kd == 3 ? -6.0f : 9.0f)) stF[1] = hard * V[i % 7]; }      // no two cylinders seal alike: that is what makes it limp a little
    for (int k = 0; k < 2; k++) { stE[k] += (stF[k] - stE[k]) * f_min(dt * (stF[k] > stE[k] ? 420.0f : 260.0f), 1.0f); stF[k] *= 1 - f_min(dt * (k ? (kd == 3 ? 46.0f : 34.0f) : 62.0f), 1.0f); }
    { static const float H[5] = {1300, 2300, 600, 1000, 1700}, Q[5] = {0.8f, 0.9f, 0.55f, 0.7f, 0.9f}, L[5] = {1.5f, 0.9f, 2.2f, 1.9f, 1.1f}; const float deep = kd == 2 ? 0.80f : kd == 3 ? 1.12f : 1.0f, rat = q * 0.62f; for (int k = 0; k < 5; k++) y += CHICKA * L[k] * stD[k].bp(rat * stE[k > 1], f_min(TAU * H[k] * deep * dt, 0.9f), Q[k]); y += CHICKA * 0.25f * rat * stE[1]; }
    if (kd != 4) {
      const float push = want && omega < free * 1.15f ? f_clamp(stC * 1.15f, 0, 1) * (0.25f + 0.75f * stCv) : 0; stU += (push - stU) * f_min(dt * (push > stU ? 70.0f : 24.0f), 1.0f); stV += (noise() * nzS * 0.9f - stV) * f_min(dt * 60, 1.0f);
      // First of all the engine itself, turned over against its own compression: dug, dug, dug. Every piston that goes over the top kicks block, sump and body, and a breath of air goes through ports and filter.
      // The kick is driven into its limits, so that its partials tell about it on a small speaker too
      static const float T[6][3] = {{95, 190, 330}, {92, 184, 320}, {78, 156, 290}, {125, 250, 430}, {95, 190, 330}, {100, 200, 360}}; float kick = 0;
      for (int k = 0; k < 3; k++) kick += (k ? k > 1 ? 1.7f : 1.3f : 0.75f) * stS[k].bp(stE[1] + 0.5f * stE[0], f_min(TAU * T[kd][k] * dt, 0.9f), 0.32f);
      kick *= 3.2f; y += TURN * (kick / (1 + 0.8f * f_abs(kick)) + 2.4f * stS[3].bp(q * stU, f_min(TAU * (kd == 3 ? 640.0f : 430.0f) * dt, 0.9f), 1.1f));
      // Behind it the starter: a low hum of gears, an octave under the speed of their teeth, which swells and sinks a little with every piston. Nothing of it above 1 kHz, or it becomes a mosquito
      // The motor has to run up first, every piston pulls it down and lets it spring back, and when the engine runs away from it the free wheel lets it race for a moment
      stOv += ((want && running && omega > free * 1.15f ? 1.0f : 0.0f) - stOv) * f_min(dt * (want ? 9.0f : 3.0f), 1.0f); const float runUp = want ? 1 - 0.55f * f_exp(-13 * stT) : 1;
      stQ = wrap(stQ + 0.5f * w * r[0] * runUp * (1.10f - ST_DIP * f_min(stU, 1.2f) + 0.45f * stOv) * (1 + 0.12f * stV) * dt);
      const float hum = (0.75f * f_sinq(stQ) + 0.70f * f_sinq(wrap(2 * stQ + 0.6f)) + (0.34f + ST_TOOTH * stU) * f_sinq(wrap(3 * stQ + 1.3f)) + (0.14f + ST_TOOTH * stU) * f_sinq(wrap(4 * stQ + 2.1f)) + 0.6f * ST_TOOTH * stU * f_sinq(wrap(6 * stQ + 0.9f)) + 0.10f * q) * (0.85f + 0.20f * f_sinq(stP[3])) * (1 + 0.10f * f_sinq(stP[2]));
      y += WHIRR * hum * (want ? (omega > free * 1.15f ? 0.10f + 0.14f * stOv : 0.28f) + 0.72f * stU : (0.30f + 0.10f * stOv) * f_min(stW / 14, 1));
    }
    for (int k = 0; k < 5; k++) y += G[k] * stB[k].bp(ex * 0.05f + kn + (k < 3 ? growl : 0), f_min(TAU * f[k] * dt, 0.9f), D[k]);
    y += 0.16f * (0.05f * ex + kn) + 0.25f * growl + r[7] * 0.02f * q * stM * (0.5f + 0.5f * gr) * (0.4f + stA);
    y += 1.5f * stB[5].bp(stC * (want && kd != 4 ? 1.0f : 0.0f), f_min(TAU * 92 * dt, 0.9f), 0.7f);      // the engine rocks on its mounts
    y *= f_max(PV(stVol), 0) * STARTER * loudest;
  } else stA = 0;
  // the fuel pump fills the pipe when the key goes on: it spins up, sinks as the pressure comes, and after two or three seconds its relay lets go. A hum inside a tank of plastic, more rush than tone
  if (prT > 0 || prA > 1e-3f) {
    if (prT > 0) { prT -= dt; prF += (1 - prF) * f_min(dt * 2.6f, 1.0f); if (prT <= 0) stK = 0.06f * PV(prime); } prA += ((prT > 0 && prC <= 0 ? 1.0f : 0.0f) - prA) * f_min(dt * (prT > 0 ? 16 : 13), 1.0f);
    const float n = noise() * nzS, f = (70 + 138 * prA) * (1.10f - 0.12f * prF) * (1 + 0.22f * n); prP[0] = wrap(prP[0] + TAU * f * dt); prP[1] = wrap(prP[1] + TAU * f * 6.97f * dt); const float a = f_sinq(prP[0]);
    y += prA * PV(prime) * PUMP * loudest * (0.42f * a + 0.40f * f_sinq(wrap(2 * prP[0] + 0.7f)) + 0.24f * f_sinq(wrap(3 * prP[0])) + 0.13f * f_sinq(prP[1]) * (1 + 0.6f * a) + 4.2f * prB.bp(n * (1 + 0.5f * a), f_min(TAU * 540 * dt, 0.9f), 0.8f) + 0.35f * n);
  } else prF = 0;
  stLp += (y - stLp) * f_min(TAU * 6500 * dt, 0.9f); return stLp;      // heard through the engine bay
}
float calm(int k, float x) { limLp[k] += (x - limLp[k]) * limK; return x - (x - limLp[k]) * limSoft; }      // takes the edge off above 3 kHz while the limiter is at work

// ---------------------------------------------------------------- main loop
// ---------------------------------------------------------------- the electric motor
// Full torque from standstill, then constant power, a little less near the top; lift the foot and it brakes, giving back energy. There is no idle and no clutch.
// Published recordings made inside real cars (Swart, Bekker and Bienert, Data in Brief 21, 2018) show what an electric car sounds like: a wide rush, deepest and strongest
// below a kilohertz, that grows with speed, and a few thin lines tied to the motor that stand only a little above it and swell when they meet a note of the bodywork.
// So there are three layers. Road and wind (evRoad), kept on the intake channel: a game that has its own leaves that channel out. The machine: the teeth of both reduction
// stages, the pull of the magnets, the inverter. And what the maker adds through loudspeakers (evSound): 0 none, 1 a reactor on the drive's own low orders, 2 a choir,
// 3 a turbine, 6 a hovering throb, 7 a warp drive, 8 an endless climb, 9 a pulsing drive, 4 a real combustion engine, simulated here like any other and turned by the speed of the car, 5 straight-cut gears that howl.
enum { EVO = 13, EVM = 9 };
float evPh[2][EVO], evAm[2][EVO], evT, evL, evSh[2], evV[8], evVa[8], evNl[4], evBed[5], evSlow[3], evRat, evW1, evRev, evIce, evMute, evFade, evKick, evThr, evShep, evBuf[MAXN], evRd[MAXN], evPw[3], evG[2][EVO], evFr[2][EVO], evVf[8], evVg[8]; Svf evB[5], evSoft[5]; int evGear, evCnt, evRun; double evTurn;
int runElectric(int frames) {
  if (frames > MAXN) frames = MAXN;
  const int mode = (int)(PV(mode) + 0.5f), on = PV(ignition) > 0.5f, kind = (int)(PV(evSound) + 0.5f), real = kind == 4 && PV(evRed) > 500; const float top = PV(redline) * 0.1047198f, most = f_max(PV(evNm), 1), kw = f_max(PV(evKw), 1) * 1000, J = f_max(PV(inertia), 0.01f);
  Rng own; own.s = 7919u * (unsigned)(PV(evSeed) + 1.5f) + 13u; for (int i = 0; i < 4; i++) own.uni(); auto some = [&](float a, float b) { return a + (b - a) * own.uni(); };      // what is different in every car, always the same in the same car
  // the notes of the case and of the bodywork: a line that passes over one of them swells
  float MF[EVM], MG[EVM], MQ[EVM]; for (int k = 0; k < EVM; k++) { MF[k] = 190 * f_pow(1.5f, (float)k) * some(0.82f, 1.2f); MG[k] = some(0.35f, 1.9f) / (1 + 0.12f * k); MQ[k] = some(3.5f, 9); }
  const float pp = PV(evPoles), z = PV(evTeeth), m2 = PV(evMesh), whine = PV(evWhine), howl = kind == 5 ? 1.0f : 0.0f, two = PV(evLow);
  // order, loudness, shaft whose turn makes it swell. Teeth of the first pair with a line on each side, teeth of the second pair, the magnets against the slots
  const float ord[EVO] = {z, pp, z + 1, 2 * z, m2, 2 * m2, 3 * m2, 6 * pp, 6 * pp - 1, 12 * pp, 2 * pp, 1, 2}, amp[EVO] = {some(0.2f, 0.9f), some(0.7f, 1.5f), some(0.04f, 0.3f), some(0.04f, 0.4f), some(0.35f, 1.35f), some(0.08f, 0.8f), some(0.02f, 0.3f), some(0.12f, 1.3f), some(0.02f, 0.2f), some(0.05f, 0.7f), some(0.6f, 1.5f), some(0.2f, 0.5f), some(0.25f, 0.8f)};
  const float bedF = some(240, 460), bedG = some(0.5f, 1.7f), deep = some(0.55f, 1.35f), body = some(0.8f, 1.3f);
  // how well the cabin is wrapped: thick glass and foam let through little of motor and road, and only the low part. A small cheap car lets in everything
  const float hush = f_clamp(PV(evHush), 0, 1), pass = 1.45f - 0.8f * hush;
  static const float IV[6] = {1.4983f, 1.3348f, 1.2599f, 1.7818f, 1.1892f, 1.6818f}, MR[4] = {1.414f, 0.707f, 1.189f, 0.5f}; const int pick = (int)(PV(evSeed) + 0.5f); const float iv = IV[pick % 6], mr = MR[pick / 6 % 4], beatR = 0.8f + 0.1f * (pick % 5);
  float (&G)[2][EVO] = evG, (&fr)[2][EVO] = evFr, (&vf)[8] = evVf, (&vg)[8] = evVg; const int nm = two > 1.01f ? 2 : 1;
  for (int f = 0; f < frames; f++) {
    const float want = PV(driveW), wn = 160; if (mode == 4) { drvA += dt * (wn * wn * (want - drvW) - 1.7f * wn * drvA); drvW += dt * drvA; }
    const int gear = mode == 4 ? (int)(PV(gearNo) + (PV(gearNo) < 0 ? -0.5f : 0.5f)) : 1; const float w = f_abs(omega), x = w / top;
    // the torque the driver asks for: gas, or the braking of a lifted foot, which fades as the car comes to a stop
    const float ped = f_clamp(PV(throttle), 0, 1), limit = f_min(most, kw / f_max(w, 1)) * (1 - 0.22f * f_clamp((x - 0.7f) / 0.3f, 0, 1)) * f_clamp((1.004f - x) * 90, 0, 1);
    float ask = !on || (mode == 4 && gear == 0) ? 0 : ped > 0.02f ? limit * f_pow(ped, 1.25f) : mode == 2 ? 0 : -0.17f * f_min(most, kw / f_max(w, 1)) * f_clamp(w / (0.05f * top), 0, 1);
    if (mode == 4) ask *= 1 - f_clamp(PV(torqueCut), 0, 1); evT += (ask - evT) * f_min(dt * 38, 1.0f); const float drag = 0.004f * most * f_clamp(w * 0.05f, 0, 1) * (1 + x);
    if (mode == 4 && gear) omega = f_max(drvW, 0); else if (mode == 2 || mode == 3) omega = PV(holdRpm) * 0.1047198f; else omega = f_max(0, omega + (evT - drag - w * 0.02f * most / top) / J * dt);
    evTurn += omega * dt; if (evTurn > 4 * PI) { evTurn -= 4 * PI; TV(cycles) += 1; }
    const float load = f_abs(evT) / most, hz = omega / TAU, n = noise() * nzS; { const float power = f_clamp(load * (0.6f + 1.6f * x), 0, 1), to = f_max(load * 0.75f, power); evL += (to - evL) * f_min(dt * (to > evL ? 9.0f : 4.5f), 1.0f); }
    // a car with two gears at the back starts in the short one: its rear motor sings higher, then drops to the note of the front one while the clutches trade places
    if (nm == 2) { const float was = evW1; if (evW1 > 0.5f ? x * two > (evL > 0.5f ? 0.96f : 0.55f) : x * two < (evL > 0.6f ? 0.75f : 0.42f)) evW1 = evW1 > 0.5f ? 0.0f : 1.0f; if (was != evW1) evMute = 0.16f; evRat += ((evW1 > 0.5f ? two : 1.0f) - evRat) * f_min(dt * 26, 1.0f); }
    evMute = f_max(0, evMute - dt);
    // ---- once in a while: where every line is and how loud the bodywork lets it be
    if (!(evCnt++ & 31)) {
      const float q = 32 * dt; for (int k = 0; k < 3; k++) evSlow[k] += (rng.bi() * 1.8f - evSlow[k]) * f_min(q * (k == 0 ? 16.0f : 5.0f), 1.0f);
      for (int m = 0; m < nm; m++) for (int k = 0; k < EVO; k++) {
        const float fq = hz * ord[k] * (m == 0 ? 1.0f : evRat * 0.9985f); fr[m][k] = fq; evAm[m][k] += (rng.bi() - evAm[m][k]) * f_min(q * 9, 1.0f); if (fq > 0.42f * sr || fq < 8) { G[m][k] = 0; continue; }
        float g = 0.22f; for (int j = 0; j < EVM; j++) { const float d = MQ[j] * (fq / MF[j] - MF[j] / fq); g += MG[j] / f_sqrt(1 + d * d); }
        const float up = howl > 0 ? 620 : 430, far = fq / 1700; g *= 1 / ((1 + (fq / up) * (fq / up)) * (1 + far * far * far * far)) * f_clamp(fq / 60, 0, 1);
        G[m][k] = g * amp[k] * f_max(0, 1 + 1.1f * evAm[m][k]) * (m == 1 ? (evMute > 0 ? 0.35f : 1.0f) : nm == 2 ? 0.6f : 1.0f);
      }
    }
    evSh[0] = wrap(evSh[0] + omega * dt); evSh[1] = wrap(evSh[1] + omega * m2 / (2.7f * z) * 1.3f * dt); const float b1 = f_sinq(evSh[0]), b2 = f_sinq(evSh[1]); float s = 0;
    for (int m = 0; m < nm; m++) for (int k = 0; k < EVO; k++) {
      if (G[m][k] == 0) continue; float& p = evPh[m][k]; p += TAU * fr[m][k] * dt; while (p > TAU) p -= TAU; float t = f_sinq(p); if (howl > 0 && k < 6) t = 0.85f * t + 0.25f * f_sinq(wrap(2 * p)) + 0.08f * f_sinq(wrap(3 * p));
      s += t * G[m][k] * (1 + 0.22f * (k >= 4 && k <= 6 ? b2 : b1));
    }
    const float push = (0.20f + 0.80f * evL) * f_clamp(hz / 6, 0, 1); s *= push * 0.12f * (1 + 0.8f * howl);
    // the drive breathes too: bearings, oil and air, a hiss with the colour of the case; and the inverter, a thin line that hides as soon as the car moves
    evNl[0] += (n - evNl[0]) * f_min(TAU * (350 + 700 * x) * dt, 1.0f); const float hiss = evB[0].bp(evNl[0], f_min(TAU * MF[1] * dt, 0.7f), 0.7f) * 0.8f + evB[1].bp(evNl[0], f_min(TAU * MF[3] * dt, 0.7f), 0.8f) * 0.4f;
    float out = (s + hiss * (0.008f + 0.12f * x + 0.05f * evL * f_clamp(hz / 25, 0, 1))) * whine;
    { const float hide = on * (0.0001f + 0.0012f * evL) / (1 + hz * 0.03f), fs = PV(evPwm); for (int k = 0; k < 2; k++) { const float fq = fs + (k ? 2 : -2) * pp * hz; if (fq < 0.45f * sr) { evPw[k] += TAU * fq * dt; while (evPw[k] > TAU) evPw[k] -= TAU; out += f_sinq(evPw[k]) * hide; } } }
    // ---- road and wind: measured levels grow about ten decibels from town to motorway, whatever the foot does
    { const float v = f_clamp(x, 0, 1.1f), grow = f_pow(v + 0.0001f, 0.72f) * f_clamp(hz / 4, 0, 1), air = v * v; evBed[0] += (n - evBed[0]) * f_min(TAU * 70 * dt, 1.0f); evBed[1] += (n - evBed[1]) * f_min(TAU * (300 + 180 * v) * dt, 1.0f); evBed[2] += (evBed[1] - evBed[2]) * f_min(TAU * (450 + 350 * v) * dt, 1.0f); evBed[3] += (evBed[0] - evBed[3]) * f_min(TAU * 24 * dt, 1.0f);
      const float hum = evB[2].bp(n, TAU * bedF * dt, 0.33f), cav = evB[3].bp(n, TAU * 212 * body * dt, 0.12f);
      evRd[f] = ((evBed[0] - evBed[3]) * 11.0f * deep * (1 + 0.25f * evSlow[0]) + hum * 0.8f * bedG * (1 + 0.18f * evSlow[1]) + cav * 0.22f + evBed[2] * (1.0f + 2.4f * air) * (1 + 0.12f * evSlow[2])) * grow * 0.36f * PV(evRoad);
      // glass, carpets and foam: measured cabins lose twelve decibels every octave above a kilohertz, and more beyond two
      evRd[f] = evSoft[1].lp(evSoft[0].lp(evRd[f], TAU * 850 * pass * dt, 1.3f), TAU * 1500 * pass * dt, 1.3f) * (1.45f - 1.05f * hush); }
    // ---- the loudspeakers
    float v = 0; const float amt = on ? PV(evAmt) : 0, tone = PV(evTone);
    if (kind && kind != 4 && kind != 5) {
      // A ship from a film: always low, always moving, and no two cars alike. Notes climb with speed, open up under load and keep a rest of light while the car rolls
      const float g = f_clamp(x * 1.1f, 0, 1);
      if (!(evCnt & 31)) {
        const float q = 32 * dt, bend = f_pow(g, 0.75f); for (int k = 0; k < 8; k++) evVa[k] += (rng.bi() - evVa[k]) * f_min(q * 4, 1.0f);
        auto bank = [&](float b, const float* O, const float* A) { for (int k = 0; k < 8; k++) { vf[k] = b * O[k]; vg[k] = A[k]; } };
        if (kind == 1) { static const float O[8] = {1, 1.5f, 2, 3, 1, 1.5f, 2, 4}, A[8] = {1.0f, 0.55f, 0.85f, 0.42f, 1.0f, 0.5f, 0.7f, 0.30f}; for (int k = 0; k < 8; k++) { const float r = k < 4 ? 1.0f : nm == 2 ? evRat : 1.006f; vf[k] = 40 + 1.6f * hz * O[k] * r * tone; vg[k] = A[k] * (k < 4 || evMute <= 0 ? 1.0f : 0.4f); } }      // reactor
        else if (kind == 2) { const float O[8] = {1, 1.0035f, iv, iv * 1.003f, 2, 2 * iv, 3, 4}, A[8] = {0.8f, 0.8f, 0.6f, 0.6f, 0.45f, 0.3f, 0.2f, 0.12f}; bank(104 * f_pow(3.2f, bend) * tone, O, A); }                       // choir
        else if (kind == 3) { const float O[8] = {1, 1.007f, 2.01f, 3.4f, iv * 2, 5.43f, 6.79f, 0.5f}, A[8] = {0.9f, 0.7f, 0.5f, 0.32f, 0.35f, 0.18f, 0.10f, 0.6f}; bank((82 + 250 * bend) * tone, O, A); }                       // turbine
        else if (kind == 6) { const float O[8] = {1, 2, 3, 2 * iv, 1.005f, 2.011f, 4, 1.5f}, A[8] = {0.9f, 0.85f, 0.5f, 0.5f, 0.8f, 0.6f, 0.25f, 0.4f}; bank(74 * f_pow(2.0f, bend) * tone, O, A); }                            // hover: a deep throb that beats faster and faster
        else if (kind == 7) { const float b = 92 * f_pow(3.0f, bend) * tone; vf[0] = b; vf[1] = b * mr; vf[2] = b * 2.008f; vf[3] = b * 0.5f; vf[4] = b * iv; for (int k = 5; k < 8; k++) vf[k] = 0; for (int k = 0; k < 8; k++) vg[k] = 0; }      // warp
        else if (kind == 8) {                                                                                                                                                                                                       // endless climb: octaves that enter at the bottom and leave at the top
          evShep += q * (evT < -0.02f * most ? -0.10f : 0.03f + 0.30f * evL + 0.05f * x) * f_clamp(hz / 4, 0, 1);
          if (evShep >= 1) { evShep -= 1; for (int k = 5; k > 0; k--) evV[k] = evV[k - 1]; } else if (evShep < 0) { evShep += 1; for (int k = 0; k < 5; k++) evV[k] = evV[k + 1]; }
          const float mid = 1.35f + 0.9f * bend; for (int k = 0; k < 6; k++) { const float o = k + evShep, d = (o - mid) / 1.05f; vf[k] = 52 * tone * f_exp2(o); vg[k] = 1.15f * f_exp(-d * d) * f_step(0, 0.7f, o) * (1 - f_step(5.2f, 6, o)); } vf[6] = 104 * tone * f_pow(2.5f, bend); vf[7] = vf[6] * iv; vg[6] = 0.6f; vg[7] = 0.4f;
        }
        else { const float O[8] = {1, 2, 3, 1.008f, 2.017f, iv, iv * 2, 4}, A[8] = {0.9f, 0.6f, 0.4f, 0.9f, 0.55f, 0.6f, 0.35f, 0.2f}; bank(88 * f_pow(2.7f, bend) * tone, O, A); }                                            // pulse
        const float br = (480 + 900 * evL * (0.4f + 0.6f * g)) * (kind == 1 ? 0.75f : 1); for (int k = 0; k < 8; k++) { const float d = vf[k] / br; vg[k] *= f_max(0, 1 + 0.8f * evVa[k]) / (1 + d * d); }
      }
      for (int k = 0; k < 8; k++) { evV[k] += TAU * vf[k] * dt; while (evV[k] > TAU) evV[k] -= TAU; if (vg[k] != 0) v += f_sinq(evV[k]) * vg[k]; }
      evThr += TAU * dt * (kind == 6 ? 2.2f + 11 * g : kind == 9 ? 3.2f + 17 * g : 0.35f + 0.8f * g) * beatR; if (evThr > TAU) evThr -= TAU; const float th = 0.5f + 0.5f * f_sinq(evThr); float air = 4;
      if (kind == 1) { v *= 0.42f * (1 + 0.28f * b1); const float d = v * 1.5f; v = 0.45f * v + 0.55f * d / (1 + f_abs(d)); }      // a small speaker driven hard: that is where the growl comes from
      else if (kind == 6) { v *= 0.34f * (0.42f + 0.80f * th); air = 7; }
      else if (kind == 7) { const float ix = 0.7f + 1.9f * evL + 0.5f * th; v = 0.62f * f_sinq(wrap(evV[0] + ix * f_sinq(evV[1]))) + 0.40f * f_sinq(wrap(evV[2] + 0.6f * ix * f_sinq(evV[3]))) + 0.30f * f_sinq(evV[4]) + 0.35f * f_sinq(evV[3]); v *= 0.62f; air = 3; }
      else if (kind == 8) { v *= 0.40f; air = 5; }
      else if (kind == 9) { v *= 0.34f * (0.22f + 1.15f * th * th); air = 5; }
      else v *= (kind == 2 ? 0.32f : 0.30f) * (0.82f + 0.3f * th);
      if (kind != 1) { const float d = v * 2.6f; v = 0.5f * v + 0.42f * d / (1 + f_abs(d)); }      // a little drive, or pure notes would sound like an organ
      const float wind = evB[4].bp(n, f_min(TAU * f_min(vf[0] * air * (kind == 6 ? 0.7f + 0.6f * th : 1), 780.0f) * dt, 0.7f), kind == 3 ? 0.35f : 0.6f) * (kind == 3 ? 1.0f : kind == 6 ? 0.8f : 0.4f);
      v = (v + wind * (0.15f + 0.85f * evL)) * (0.09f * f_clamp(hz / 8, 0, 1) + 0.20f * f_pow(g, 0.6f) + 0.56f * evL * (0.45f + 0.55f * f_clamp(x * 2.2f, 0, 1)));
      v = evSoft[4].lp(v, TAU * 1900 * dt, 1.3f);
    }
    evBuf[f] = evSoft[3].lp(evSoft[2].lp(out, TAU * 900 * pass * dt, 1.25f), TAU * 1700 * pass * dt, 1.25f) * (1.7f - 1.35f * hush) + v * amt * 2.0f;
    if (real) {
      // the engine is not in the car, but it is a whole engine: here is only its gearbox, which exists just as numbers
      const float gears = f_max(1, PV(evGears)), red = PV(evRed), lo = 850; float to;
      if (gears < 1.5f) to = lo + (red * 0.97f - lo) * f_clamp(x, 0, 1.03f);
      else {
        // steps like those of the twin-clutch gearbox it imitates: the first long, the last ones close
        auto high = [&](int g) { return 0.19f * f_pow(1.10f / 0.19f, f_pow(g / (gears - 1), 0.88f)); };      // the speed at which gear g reaches the red line, as a part of top speed
        const float up = 0.62f + 0.36f * f_clamp(ped * 1.15f, 0, 1); if (evMute <= 0) { if (evGear < gears - 1 && x > high(evGear) * up) { evGear++; evMute = 0.085f; evKick = 1; } else if (evGear > 0 && x < high(evGear - 1) * (up - 0.24f)) { evGear--; evMute = 0.10f; evKick = -1; } }
        to = red * x / high(evGear); to = f_max(to, lo + 1900 * ped * f_clamp(1 - x / 0.05f, 0, 1)); to = f_min(f_max(to, lo), red);
      }
      evRev += (to - evRev) * f_min(dt * 34, 1.0f);
    }
  }
  const float w = omega, p = evT * w; float exA = 0, inA = 0, meA = 0;
  const float stays = on || evIce > 30 ? 1.0f : 0.0f;      // switched off, it runs down and then it is gone
  if (real && (stays > 0 || evFade > 0.001f)) {
    // the same pipes, cylinders and turbo as in a car that burns petrol, at the speed this one asks for
    const float keep[8] = {PV(evKw), PV(mode), PV(holdRpm), PV(throttle), PV(redline), PV(idle), PV(torqueCut), PV(gear)}; const double turns = TV(cycles); running = evRun; omega = evIce > 0 ? evIce : 90;
    PV(evKw) = 0; PV(mode) = 3; PV(holdRpm) = on ? evRev : 0; PV(throttle) = !on ? 0 : evMute > 0 && evKick > 0 ? 0.0f : evMute > 0 && evKick < 0 ? 0.6f : f_max(keep[3], 0.02f); PV(redline) = PV(evRed); PV(idle) = 850; PV(torqueCut) = 0;
    run(frames); evIce = omega; evRun = running; omega = w; PV(evKw) = keep[0]; PV(mode) = keep[1]; PV(holdRpm) = keep[2]; PV(throttle) = keep[3]; PV(redline) = keep[4]; PV(idle) = keep[5]; PV(torqueCut) = keep[6]; PV(gear) = keep[7]; TV(cycles) = (float)turns;
    const float level = PV(evAmt); for (int f = 0; f < frames; f++) { evFade += (stays - evFade) * f_min(dt * 60, 1.0f); const float a = level * evFade; outEx[0][f] *= a; outEx[1][f] *= a; outMe[f] = outMe[f] * a + evBuf[f] * loudest; outIn[f] = outIn[f] * a + evRd[f] * loudest; outBo[f] *= a; } exA = TV(ampEx); inA = TV(ampIn); meA = TV(ampMe);
  } else for (int f = 0; f < frames; f++) { stillG += ((on || w > 2 ? 1.0f : 0.0f) - stillG) * f_min(dt * 8, 1.0f); if (stillG < 1e-4f) stillG = 0; outMe[f] = evBuf[f] * loudest * stillG; outIn[f] = evRd[f] * loudest * stillG; outEx[0][f] = outEx[1][f] = outBo[f] = 0; meA = f_max(meA, f_abs(evBuf[f])); }
  TV(ampEx) = exA; TV(ampIn) = inA; TV(ampMe) = meA;
  running = on; TV(torque) = evT; TV(power) = p * 1e-3f; TV(rpm) = omega * 9.5493f; TV(running) = (float)on; TV(lock) = mode == 4 && PV(gearNo) != 0 ? 1.0f : 0.0f; lockF = TV(lock); TV(clutchTq) = evT; TV(clutchMax) = 4 * most; TV(map) = PV(ambP); TV(egt) = PV(ambT); TV(lambda) = 1; TV(boost) = 0;
  TV(cut) = omega > top * 0.998f && PV(throttle) > 0.1f ? 1.0f : 0.0f; TV(gear) = PV(gearNo); TV(shake) = 0; TV(shifting) = 0; TV(pop) = 0; TV(fuelFlow) = TV(air) = 0; TV(bmep) = 0; TV(thr) = PV(throttle); TV(theta) = 0; TV(ve) = 0; TV(knock) = 0;
  return frames;
}

void evReset(int keep) {
  if (PV(evSound) < 3.5f || PV(evSound) > 4.5f || PV(evRed) < 500) loudest = 1.0f;      // with a real engine behind the loudspeakers its own loudness counts
  for (int m = 0; m < 2; m++) for (int k = 0; k < EVO; k++) evPh[m][k] = 0.37f * k, evAm[m][k] = 0; for (int k = 0; k < 8; k++) evV[k] = 0.7f * k, evVa[k] = 0; for (int k = 0; k < 5; k++) evB[k] = Svf(), evBed[k] = 0; evThr = evShep = 0; for (int k = 0; k < 5; k++) evSoft[k] = Svf(); evNl[0] = evPw[0] = evPw[1] = evSlow[0] = evSlow[1] = evSlow[2] = 0; evCnt = 0; evSh[0] = evSh[1] = 0; evMute = 0;
  if (!keep) { evT = evL = 0; evGear = 0; evRev = 850; evIce = evFade = 0; evRun = 0; evW1 = 1; evRat = f_max(1, PV(evLow)); }
}
// The engine behind the loudspeakers has a red line and an idle of its own: its pipes and its turbo are built for those
void build(float sampleRate, int keep) {
  const float red = PV(redline), idle = PV(idle); const int own = PV(evKw) > 0.5f && PV(evRed) > 500; if (own) { PV(redline) = PV(evRed); PV(idle) = 850; } build1(sampleRate, keep); if (own) { PV(redline) = red; PV(idle) = idle; }
}

int run(int frames) {
  if (PV(evKw) > 0.5f) return runElectric(frames);
  if (frames > MAXN) frames = MAXN;
  const float pAtm = PV(ambP) * 1e5f;
  const int forced = (int)(PV(forced) + 0.5f), mode = (int)(PV(mode) + 0.5f);
  const float Jc = f_max(PV(inertia), 0.002f);
  const float nzk = 1 - f_exp(-TAU * 1300 * dt), nzh = 1 - f_exp(-TAU * (PV(mufType) > 0.5f ? 1300 : 3200) * dt), nik = 1 - f_exp(-TAU * 1700 * dt), slk = 1 - f_exp(-TAU * 14 * dt);
  thrK = f_min(dt * (mode == 4 ? 90 : 260), 1.0f);        // a game moves the pedal 60 times a second: smooth that too
  const float bovArea = 7.5e-4f * PV(compDia) * PV(compDia) / 2800;
  const float micScale = 1.2f / (4 * PI * 1.0f);     // pressure at one metre from a pulsating source
  int bad = 0;
  for (int f = 0; f < frames; f++) {
    if ((++clk & 7) == 0) control();
    thrEff += (thrTo - thrEff) * thrK;               // a real plate has no steps: moving it 6000 times a second made it ring
    float rpm = omega * 9.5493f;
    int fuelCutWas = cutFuel; int sparkCut = curSp > 0.5f; int cutSave = cut; if (sparkCut) cut = 1;

    // advance the crank
    float dDeg = omega * dt * 57.29578f;
    theta += dDeg; if (theta >= 720) theta -= 720;
    float th = (float)theta;

    for (int i = 0; i < nres; i++) res[i].prim();

    // cylinders (they also set the fluxes at the valve ends of their pipes)
    float W = 0; dpSum = 0; lastTorque = 0;
    for (int i = 0; i < ncyl; i++) stepCyl(cyl[i], th, dDeg, vkNow, vvNow, W);
    cut = cutSave;

    // every other pipe end faces a volume
    float qEx[2] = {0, 0}, qIn = 0, vEx[2] = {0, 0}, mEx[2] = {0, 0}, vIn = 0;
    for (int i = 0; i < npipe; i++) {
      Pipe& p = pipe[i];
      for (int s = 0; s < 2; s++) {
        End& e = p.e[s]; if (e.kind != BC_RES) continue;
        int c = s ? p.off + p.n - 1 : p.off; float v = s ? -vel[c] : vel[c];
        Res& r = res[e.idx]; float p0 = r.p, T0 = r.T; if (r.junc) continue;
        if (e.radiates) {
          float Z = f_sqrt(p.g * prs[c] * rho[c]), inc = 0.5f * (prs[c] - pAtm - Z * v);
          e.lp += (inc - e.lp) * e.lpk; p0 = pAtm + (inc - e.lp) * 0.9f + (p.g > 1.36f ? PV(ram) : 0); T0 = PV(ambT);
        }
        float cdaKeep = e.cda; if (e.throttled > 0.5f) e.cda = e.A * f_clamp(thrEff, 0.0002f, 1.0f) * 0.93f;
        pipeEnd(e, p, rho[c], v, prs[c], p0, T0);
        e.cda = cdaKeep;
        r.dm -= e.mdot; r.dE -= e.Fe * e.A;
        if (e.radiates) {
          float q = -e.v * e.A; if (e.throttled > 0.5f) { e.t1 += (q - e.t1) * plateK; e.t2 += (e.t1 - e.t2) * plateK; q = e.t2; }
          if (p.type == 0 || p.type == 6) { qIn += q - e.qPrev; vIn += f_abs(e.v) * e.A; }
          else {
            int l = p.type == 1 ? (cylIn[p.owner].line > 0.5f ? 1 : 0) : p.owner;
            float dq = q - e.qPrev, M = f_abs(e.v) / 340; M /= f_sqrt(f_sqrt(1 + 40 * M * M * M * M));
            e.qSlow += (q - e.qSlow) * slk; float beat = f_abs(q - e.qSlow) / (f_abs(e.qSlow) + 0.02f * e.A * 340); beat = f_min(beat, 2.0f);      // how much the flow comes in bursts
            qEx[l] += dq; vEx[l] += M * M * M * e.A * (0.12f + beat); mEx[l] = f_max(mEx[l], M);
          }
          e.qPrev = q;
        }
      }
    }

    // A chain of plain chambers swallows more and more as the engine turns faster, until only a thin note is left. Real silencers have
    // tubes full of holes and thin walls: the low notes of every bang always get through, and they grow with the engine.
    if (shellK > 0) { float q[2] = {0, 0}; for (int i = 0; i < ncyl; i++) q[cyl[i].line] += f_max(cyl[i].mdEx, 0.0f); for (int l = 0; l < nLine; l++) { const float d = (q[l] - shellQ[l]) * shellK; shellQ[l] = q[l]; shellA[l] += (d - shellA[l]) * shellF; shellB[l] += (shellA[l] - shellB[l]) * shellF; } }

    // Where pipes meet: one common pressure, no mass left behind (constant-pressure junction).
    // Gas that leaves the junction has the junction's own density, whatever fills the pipe it goes into.
    for (int it = 0; it < 2; it++) {
      for (int i = 0; i < nj; i++) { Res& r = res[jRes[i]]; r.jn = r.jd = r.jm = r.jh = 0; }
      for (int k = 0; k < nje; k++) {
        Pipe& p = pipe[jeP[k]]; int s = jeS[k]; End& e = p.e[s]; Res& r = res[e.idx];
        int c = s ? p.off + p.n - 1 : p.off; float ro = rho[c], pr = prs[c], v = s ? -vel[c] : vel[c], Zi = 1 / f_sqrt(p.g * pr * ro);
        float w = e.A * (e.v > 0 ? r.p / (R * r.T) : ro); r.jn += w * (pr * Zi - v); r.jd += w * Zi; e.lp0 = v - pr * Zi; e.lp1 = Zi;
      }
      for (int i = 0; i < nj; i++) { Res& r = res[jRes[i]]; r.p = f_clamp(r.jn / r.jd, 3000.0f, 3e7f); }
      for (int k = 0; k < nje; k++) { Pipe& p = pipe[jeP[k]]; End& e = p.e[jeS[k]]; Res& r = res[e.idx]; e.v = f_clamp(e.lp0 + r.p * e.lp1, -800.0f, 13.0f * f_sqrt(r.T)); }      // never faster than two thirds of sound on the way in
    }
    for (int k = 0; k < nje; k++) {                  // first what arrives...
      Pipe& p = pipe[jeP[k]]; int s = jeS[k]; End& e = p.e[s]; Res& r = res[e.idx]; e.pb = r.p;
      if (e.v > 0) continue;
      int c = s ? p.off + p.n - 1 : p.off; float ro = rho[c], a = f_sqrt(p.g * prs[c] / ro); e.v = f_max(e.v, -0.98f * a);
      float h = p.cp * prs[c] / (ro * R) + 0.5f * e.v * e.v; e.Fm = ro * e.v; e.mdot = e.Fm * e.A; e.Fp = r.p + e.Fm * e.v; e.Fe = e.Fm * h; r.jm -= e.mdot; r.jh -= e.mdot * h;
    }
    for (int i = 0; i < nj; i++) { Res& r = res[jRes[i]]; r.jn = 0; if (r.jm > 1e-9f) { r.jh /= r.jm; r.T = r.jh / 1157; } else r.jh = r.T * 1157; }
    for (int k = 0; k < nje; k++) { End& e = pipe[jeP[k]].e[jeS[k]]; if (e.v > 0) res[e.idx].jn += e.v * e.A; }
    for (int k = 0; k < nje; k++) {                  // ...then what leaves, sharing exactly that mass
      End& e = pipe[jeP[k]].e[jeS[k]]; if (e.v <= 0) continue; Res& r = res[e.idx];
      e.Fm = r.jm / r.jn * e.v; e.mdot = e.Fm * e.A; e.Fp = r.p + e.Fm * e.v; e.Fe = e.Fm * r.jh;
    }

    // throttle plate between airbox (or charge pipe) and plenum
    if (rPlen != rAtm) {
      float cda = PV(itb) > 0.5f ? thrA * 1.6f : thrA * thrEff;
      float md = orifice(cda, res[rChg].p, res[rChg].T, res[rPlen].p, res[rPlen].T, 1.4f);
      moveGas(rChg, rPlen, md);
      vIn += f_abs(md) * 0.4f;
    }
    if (forced) {
      float rj = mode == 2 && PV(clutchIn) > 0.5f ? 0.08f : 1.0f;    // clutchIn doubles as "fast settle" on the dyno
      int n = forced == 1 ? nLine : 1; for (int l = 0; l < n; l++) boostStep(l, rj);
      // blow-off valve
      float dp = res[rChg].p - res[rPlen].p, want = (PV(bov) > 0.5f && forced != 2 && thrEff < 0.25f && thrCmd < 0.5f && (dp > 2.2e4f || PV(itb) > 0.5f) && res[rChg].p - pAtm > 9e3f) || (forced == 2 && (dp > 4e4f || (thrCmd < 0.3f && thrEff < 0.3f && res[rChg].p > res[rBox].p + 2e3f))) ? 1.0f : 0.0f;      // a supercharger cannot stop: with the foot off the pedal its bypass opens and it turns for nothing
      bovOpen += (want - bovOpen) * dt * (want > bovOpen ? 220 : 35);
      if (bovOpen > 0.004f) {
        int to = PV(bov) > 1.5f ? rAtm : rBox; float m = orifice(bovArea * bovOpen, res[rChg].p, res[rChg].T, res[to].p, res[to].T, 1.4f);
        moveGas(rChg, to, m); { const float b = f_max(PV(boost), 0.25f), d = f_clamp(((res[rChg].p - res[to].p) * 1e-5f - 0.03f) / b, 0, 1.15f); bovJet = forced == 2 ? 0 : d * bovOpen * f_clamp(f_sqrt(b), 0.62f, 1.2f); }      // loud while the pressure is high, gone when it has fallen
      } else bovJet = 0;
    }

    // unburned mixture in the exhaust can light up
    int nl = PV(exMode) < 0.5f ? 0 : nLine;
    for (int l = 0; l < nl; l++) {
      float V = (PV(colLen) + PV(midLen)) * 1e-3f * PI * 0.25f * PV(colDia) * PV(colDia) * 1e-6f + PV(mufVol) * 1e-3f * 0.4f + 1e-3f;
      float fl = f_abs(pipe[cyl[0].exPipe].e[0].mdot);
      (void)fl;
      float leak = dt * (2.5f + omega * Vd * ncyl / (4 * PI) / V * 0.5f / nLine);
      fuelPoolF[l] -= fuelPoolF[l] * leak; fuelPoolA[l] -= fuelPoolA[l] * leak;
      float burn = f_min(fuelPoolF[l], fuelPoolA[l] / fuelAFR);
      Res& r = res[rColl[l]]; float e = burn * fuelLHV / V;      // J per m3 waiting to burn
      if (popT[l] <= 0 && e > 7e3f && r.T > 620 && PV(pops) > 0.01f && ((thrCmd < 0.12f && rpm > PV(idle) * 1.6f + 500) || limBang)) {   // lifting off, or when the limiter gives the spark back
        float rate = f_min((e - 9e3f) * 2.2e-4f, 26.0f) * f_step(640, 900, r.T) * f_min(0.9f * PV(pops) * PV(pops), 1.0f) * (PV(pops) > 0.75f ? 1 + 1.2f * (PV(pops) - 0.75f) : 1.0f);
        if (limBang || rng.uni() < rate * dt) { limBang = 0; popE[l] = burn * fuelLHV * (0.25f + 0.5f * rng.uni()) * f_min(0.35f + PV(pops), 1.2f); popT[l] = 0.0012f + 0.0016f * rng.uni(); popE[l] = f_min(popE[l], PV(pops) > 0.75f ? 420.0f + 500 * (PV(pops) - 0.75f) : 420.0f) / popT[l]; popPipe[l] = rng.uni() < 0.45f ? pipCol[l] : pipMid[l]; { int n = pipe[popPipe[l]].n; popCn[l] = 2 + (int)(n * 0.45f); popC0[l] = (int)(rng.uni() * (n - popCn[l])); } fuelPoolF[l] -= burn * 0.8f; fuelPoolA[l] -= burn * 0.8f * fuelAFR; popFlash = 1; }
      }
      if (popT[l] > 0) {                                // the burning pocket fills a stretch of pipe
        popT[l] -= dt; Pipe& q = pipe[popPipe[l]]; float vol = 0; int a = q.off + popC0[l], b = a + popCn[l];
        for (int i = a; i < b; i++) vol += q.dx * areaF[i];
        float de = f_min(popE[l] / vol, 1.3e8f) * dt; for (int i = a; i < b; i++) prs[i] += de * (q.g - 1);
      }
    }
    if (nl == 0) { fuelPoolF[0] = fuelPoolA[0] = fuelPoolF[1] = fuelPoolA[1] = 0; }
    popFlash *= 1 - dt * 9;

    stepCells(16, cellSplit, 0, pipeSplit, 1.4f); stepCells(cellSplit, ncell, pipeSplit, npipe, 1.33f);
    for (int i = 0; i < nres; i++) { Res& r = res[i]; if (!r.fixed && !r.junc) { r.m = f_max(r.m + r.dm * dt, 1e-8f); r.E = f_max(r.E + r.dE * dt, 10.0f * r.V); if (r.g < 1.36f && r.V > 1e-3f) r.E -= r.E * dt * 1.2f * f_clamp((r.T - 500) / 1000, 0, 1); } r.dm = r.dE = 0; }

    // crank dynamics
    float Sp = 2 * PV(stroke) * 1e-3f * omega / TAU;
    float fm = (0.32f + 0.045f * Sp + 0.0011f * Sp * Sp + 0.0045f * TV(pmax)) * 1e5f * PV(friction);
    float tf = fm * Vd * ncyl / (4 * PI), tg = dDeg > 1e-6f ? W / (dDeg * 0.0174532925f) : 0;
    if (dDeg <= 1e-6f) { tg = 0; for (int i = 0; i < ncyl; i++) { } }
    float net = tg + lastTorque - tf * f_clamp(omega * 0.5f, 0, 1);
    float load = 0;
    // the starter: full pull when it is slow, none at the speed it turns by itself. Until the crank has gone round a few times nothing burns: the control unit first has to learn where the pistons are, an old carburettor has to wet its pipes
    { const int kd = (int)(PV(stKind) + 0.5f); const float top = kd == 2 ? 165.0f : kd == 3 ? 290.0f : kd == 5 ? 330.0f : kd == 4 ? 480.0f : 215.0f; stLoad = 0;
      if (PV(starter) > 0.5f && stT > 0.035f) { stLoad = f_clamp((top - rpm) / (top * 0.42f), 0, 1); const float full = (kd == 3 && ncyl > 3 ? 0.5f : kd == 3 && ncyl > 2 ? 1.0f : kd == 3 && ncyl > 1 ? 0.7f : kd == 1 && !diesel ? 0.8f : 1.0f) * (6 + (diesel ? 520 : 330) * Vd * ncyl * 1e3f / f_sqrt((float)ncyl)); net += stLoad * full; const float pu = f_clamp(-(tg + lastTorque) / full * 1.5f - 0.12f, 0, 1.3f); if (!running && asleep) net -= 0.62f * f_max(tg + lastTorque, 0) + full * 0.9f * f_clamp(rpm / top - 0.72f, 0, 1.5f); stC += (pu - stC) * f_min(dt * (pu > stC ? 160.0f : 60.0f), 1.0f); }
      if (running) { asleep = 0; turned = 0; need = 0; } else { if (need <= 0) need = PV(stTurns) * (0.8f + 0.5f * rng.uni()) * TAU; if (omega > 3) turned += omega * dt; else if (PV(starter) < 0.5f) turned = 0; asleep = turned < need; } }
    if (wantGear != curGear && shiftT <= 0) { curGear = wantGear; }
    int gsel = mode == 4 ? (int)(PV(gearNo) + (PV(gearNo) < 0 ? -0.5f : 0.5f)) : (int)(PV(gear) + 0.5f);
    if (gsel != wantGear) { wantGear = gsel; shiftLen = f_clamp((PV(shiftDn) > 0 && gsel < curGear ? PV(shiftDn) : PV(shiftMs)) * 1e-3f, 0.03f, 1.5f); shiftT = mode != 4 ? 0.13f : PV(assist) > 0.5f && curGear && gsel ? shiftLen : 0; if (PV(dogs) > 0 && mode == 4 && !curGear && gsel) { const float A = PV(dogs) * (0.62f + 0.38f * f_min(rpm / 2500, 1)) * (running ? 1.0f : 0.45f); clT[0] = 0.022f; clA[0] = A; clT[1] = 0.060f; clA[1] = 0.30f * A; } if (PV(dogs) > 0 && mode == 4 && !gsel) { clT[2] = 0.012f; clA[2] = -0.35f * PV(dogs); } if (PV(dogs) > 0 && mode == 4 && gsel) { dogT = curGear ? f_max(shiftLen * 0.45f, 0.012f) : 0.01f; dogA = PV(dogs) * (curGear ? 0.55f + 0.25f * f_min(rpm / PV(redline), 1) : 1.0f); if (curGear) { clT[0] = dogT + 0.004f; clA[0] = 0.16f * PV(dogs); clT[1] = dogT + 0.034f; clA[1] = -0.20f * PV(dogs); } } if (mode == 4 && shiftT > 0) { syncTo = gsel > curGear ? 1 : -1; syncT = shiftT + 0.36f; blip = syncTo < 0 && running; blipT = blipRise = blipF = 0; blipW = omega; } }
    if (running && !diesel && thrCmd < 0.03f && (mode < 2 || mode == 4) && PV(ignition) > 0.5f && PV(starter) < 0.5f) {
      // the quick part of idle control: spark reserve and alternator load push gently towards the target speed
      float e = f_clamp((PV(idle) - rpm) / PV(idle), -0.5f, 0.5f), way = 1 - f_step(0.35f, 0.5f, -e);
      net += f_clamp(e * 55, e > 0 ? 0 : -9.0f, 14.0f) * Vd * ncyl * 1e3f * way * f_step(0.35f, 0.6f, rpm / PV(idle));
    }
    float slip = 0;
    if (mode == 4) {
      // The game owns the car, the engine owns itself, the clutch joins them. The gearbox speed arrives once per frame:
      // follow it along a smooth curve, or every frame would be heard.
      float want = PV(driveW), wn = 160; drvA += dt * (wn * wn * (want - drvW) - 1.7f * wn * drvA); drvW += dt * drvA;
      float cap = 2.0f * f_max(Vd * ncyl * 1e3f, 0.1f) * 120 * (1 + 1.3f * (forced ? PV(boost) : 0)) * f_clamp(1.15f - 1.2f * PV(clutchPed), 0, 1);
      if (curGear == 0) cap = 0;
      if (PV(assist) > 0.5f) {
        if (drvW < PV(idle) * 0.1047f * 1.05f) cap *= 0.55f * f_step(PV(idle) * 1.05f, f_max(PV(idle) * 2.6f, PV(redline) * 0.42f), rpm);      // slips off the line, and lets go before the engine stalls
        const int box = PV(shiftDn) > 0 && syncTo < 0 && !(PV(seamless) > 0.5f) ? (PV(shiftDn) > 120 ? 2 : 0) : (int)(PV(shiftKind) + 0.5f), two = PV(seamless) > 0.5f;
        if (PV(slipRpm) > 0 && PV(torqueMax) > 0 && lockF < 0.5f && drvW < PV(slipRpm) * 0.1047f) cap = f_min(2.0f * f_max(Vd * ncyl * 1e3f, 0.1f) * 120 * (1 + 1.3f * (forced ? PV(boost) : 0)), tcLim * 1.04f) * f_step(f_max(PV(idle) * 1.1f, PV(slipRpm) * 0.55f), PV(slipRpm) * 1.02f, rpm);      // off the line the clutch passes what the tyre can take, no more
        else if (PV(torqueMax) > 0 && lockF < 0.5f && syncTo > 0) cap = f_min(cap, tcLim * 1.35f);
        if (blip) cap *= box == 1 ? 0.10f : 0.015f;          // open while the blip is at work
        else if (shiftT > 0 && box == 1) {                       // the converter and its clutches never let go: they pass the torque on while the engine slides to the new speed
          const float gap = f_abs(omega - drvW), pull = Jc * gap / f_max(shiftT, 0.05f); cap = f_min(cap, syncTo > 0 ? f_max(TV(torque), 0) + pull : 0.5f * pull + 5);
        }
        else if (shiftT > 0 && box == 2) { const float k = shiftT / f_max(shiftLen, 0.03f); cap *= k > 0.45f ? 0 : 0.34f * (1 - k / 0.45f); }
        else if (two && syncTo > 0) { }      // the next gear is already in: the engine is dragged to its speed and the push never stops
        else if (shiftT > 0.03f) cap *= 0.15f;
        else if (f_abs(omega - drvW) > 15 && lockF < 0.5f) { slipT += dt; cap *= f_min(0.4f + 0.6f * PV(kick) + slipT * 5, 1.0f) * (1 + 0.8f * PV(kick)); } else slipT = 0;      // brings the two speeds together without a kick, but never slides for long
      }
      clutchCap += (cap - clutchCap) * f_min(dt * 200, 1.0f);
      // a clutch disc is held by springs: pulses go through softened, and a sudden pedal makes the car nod
      float sp = omega - drvW, ck = Jc * 4900, cc = Jc * 126 + 0.5f; clutchPhi += sp * dt; float ts = clutchPhi * ck + sp * cc, hold = 1;
      if (ts > cap || ts < -cap) { ts = f_clamp(ts, -cap, cap); clutchPhi = f_clamp((ts - sp * cc) / ck, -cap / ck, cap / ck); hold = cap > 1 && f_abs(sp) < 6 ? 1 : 0; }
      clutchT += (ts - clutchT) * f_min(dt * 120, 1.0f); lockF += (hold - lockF) * f_min(dt * 90, 1.0f);
      omega = f_max(0.0f, omega + (net - ts - PV(load) * f_clamp(omega * 0.1f, -1, 1)) / Jc * dt);
      if (omega < 6 && PV(starter) < 0.5f) omega *= 1 - dt * 8;
    } else if (mode == 3) {                                 // the game owns the speed: follow it closely, without steps
      omega = f_max(omega + (PV(holdRpm) * 0.104719755f - omega) * f_min(dt * 55, 1.0f), 1.0f);
    } else if (mode == 2) {
      // the dyno holds the speed: approach the target at a limited rate
      float tgt = PV(holdRpm) * 0.104719755f, lim = 900 * dt; float d = f_clamp(tgt - omega, -lim, lim);
      omega = f_max(omega + d, 1.0f);
    } else {
      if (mode == 1) {
        static const int gi[9] = {0, P_g1, P_g2, P_g3, P_g4, P_g5, P_g6, P_g7, P_g8};
        float mv = PV(mass), drag = 0.6f * PV(cda) * wheelV * wheelV + (wheelV > 0.05f ? 0.012f * mv * 9.81f : 0) + PV(brake) * mv * 8.0f * (wheelV > 0.05f ? 1 : 0);
        float F = -drag;
        if (curGear > 0 && shiftT <= 0.03f) {
          float G = P[gi[curGear]] * PV(finalG), wt = wheelV / PV(wheelR) * G;
          float cap = 1.8f * f_max(Vd * ncyl * 1e3f, 0.1f) * 115 * (1 + 1.2f * (forced ? PV(boost) : 0));
          float eng = wt > PV(idle) * 0.1047f * 1.05f ? 1.0f : f_step(PV(idle) * 1.1f, f_max(PV(idle) * 2.6f, PV(redline) * 0.42f), rpm);
          float ts = f_clamp((omega - wt) * (Jc * 900 + 2), -cap * eng, cap * eng); slip = ts; load = ts;
          F += ts * G / PV(wheelR) * 0.93f;
        }
        wheelV = f_max(0.0f, wheelV + F / mv * dt);
      } else wheelV *= 1 - dt * 0.4f;
      omega = f_max(0.0f, omega + (net - load - PV(load) * f_clamp(omega * 0.1f, -1, 1)) / (Jc + PV(loadJ)) * dt);
      if (omega < 6 && PV(starter) < 0.5f) omega *= 1 - dt * 8;
    }
    (void)slip; (void)fuelCutWas;
    if (rpm > PV(idle) * 0.55f && PV(ignition) > 0.5f && !asleep) running = 1; if (rpm < 120) running = 0;

    // what a rev counter shows: every bang pushes the crank a little, and a needle that caught it at random moments would shiver
    { const float k = f_min(dt * f_max(rpm, 400) * (1.0f / 120) * 3.2f, 0.5f); rpmA += (omega * 9.5493f - rpmA) * k; rpmS += (rpmA - rpmS) * k; }
    // per-cycle averages
    cycW += W + lastTorque * dDeg * 0.0174532925f; cycAng += dDeg; cycFr += fm * dDeg; cycTime += dt; vibr = tg;
    TV(tInst) = tg + lastTorque - tf; { float d = TV(tInst) - TV(torque); shake += (d * d - shake) * f_min(dt * 12, 1.0f); }
    if (cycAng >= 720) {
      float fmA = cycFr / cycAng, disp = Vd * ncyl, wf = fmA * disp;
      TV(torque) = (cycW - wf) / (4 * PI); TV(power) = TV(torque) * omega * 1e-3f;
      TV(imep) = cycW / disp * 1e-5f; TV(fmep) = fmA * 1e-5f; TV(bmep) = TV(imep) - TV(fmep);
      TV(ve) = cycAir / (disp * pAtm / (R * PV(ambT))); TV(pmax) = cycPk * 1e-5f;
      TV(egt) = cycEgtM > 0 ? cycEgtE / cycEgtM : 300; TV(air) = cycAir / cycTime * 1e3f; TV(fuelFlow) = cycFuel / cycTime * 1e3f;
      TV(bsfc) = TV(power) > 0.5f ? cycFuel / cycTime * 3.6e6f / TV(power) : 0;
      TV(knock) = cycKnock; TV(misfire) = cycMis; TV(cycles) += 1;
      if (cycKnock <= 0) knockRet = f_max(0.0f, knockRet - (mode == 2 ? 0.5f : 0.22f));
      TV(residual) = cyl[0].residual * 100; TV(ca50) = cyl[0].ca50; TV(retard) = knockRet; TV(adv) = curAdv;
      TV(lambda) = diesel ? (cycFuel > 0 ? cycAir / (cycFuel * fuelAFR) : 9) : curLam;
      cycW = cycAng = cycAir = cycFuel = cycEgtE = cycEgtM = cycPk = cycFr = cycKnock = cycTime = cycMis = 0;
    }
    float mapNow = (rPlen == rAtm ? prs[pipe[cyl[0].inPipe].off + pipe[cyl[0].inPipe].n / 2] : res[rPlen].p) * 1e-5f;
    TV(map) += (mapNow - TV(map)) * dt * 25;

#if EAES_VISUALS
    // scope of cylinder 1
    if (!blind) {
      Cyl& c = cyl[0]; float a = th - c.offs; if (a < 0) a += 720; int k = (int)a; if (k > 719) k = 719; if (k < 0) k = 0;
      Pipe &pi = pipe[c.inPipe], &pe = pipe[c.exPipe];
      scope[SC_P][k] = c.p * 1e-5f; scope[SC_VOL][k] = c.V * 1e6f; scope[SC_LI][k] = c.liftIn; scope[SC_LE][k] = c.liftEx;
      scope[SC_PIN][k] = prs[pi.off + pi.n - 1] * 1e-5f; scope[SC_PEX][k] = prs[pe.off] * 1e-5f; scope[SC_MIN][k] = c.mdIn * 1e3f; scope[SC_MEX][k] = c.mdEx * 1e3f; scope[SC_T][k] = c.T; scope[SC_XB][k] = c.burning == 1 ? c.xb : (c.fired && c.prevB > 0 && c.prevB < 140 ? 1.0f : 0.0f);
    }

    if (!blind) {
      int b = (int)(th * SNB / 720.0f); if (b >= SNB) b = SNB - 1; if (b < 0) b = 0;
      if (b != snapBin) {
        snapBin = b; int k = 0;
        for (int i = 0; i < npipe; i++) { Pipe& q = pipe[i]; for (int j = 0; j < q.n && k < SNC; j++) snap[b][k++] = prs[q.off + j] * 1e-5f; }
        snapCells = k;
      }
    }
#endif

    // ------------------------------------------------ sound, in pascal at one metre
    // Loud waves travel faster at their crest than at their foot, so on the way out every pulse grows a steep front: it is what
    // makes a hard-working engine rasp. Pipes made of 3 cm cells lose part of it, and it is put back here.
    // With few cylinders every bang is heard on its own, and no two are alike: a manifold cast around the engine has a longer way
    // and a tighter bend for some of them. It is the growl of an ordinary four; without it the pipe only hums one note.
    if (rough > 0) { const float st = dDeg * grStep; for (int k = 0; k < 3; k++) grain[k].run(st); }
    const float jetK = diesel ? 1.0f : 0.10f + 0.75f * f_step(900, 4200, omega * 9.5493f);      // at idle an exhaust puffs, it does not hiss
    float raw[2]; exAt = (exAt + 1) & 63;
    for (int l = 0; l < 2; l++) {
      exQ[l] += qEx[l] - exQ[l] * slk; exLine[l][exAt] = exQ[l] * steepA;                  // speed of the gas at the mouth, without its steady part
      float d = f_clamp(steepD + grain[l].d - steepK * exU[l], 2.0f, 60.0f); int i = (int)d; float t = d - i, a = exLine[l][(exAt - i + 1) & 63], b = exLine[l][(exAt - i) & 63], c = exLine[l][(exAt - i - 1) & 63], e = exLine[l][(exAt - i - 2) & 63];
      float u = b + 0.5f * t * (c - a + t * (2 * a - 5 * b + 4 * c - e + t * (3 * (b - c) + e - a))), y = (u - exU[l]) * soundK; exU[l] = u;
      float n = noise() * nzS * vEx[l] * 0.25e5f * grNz * jetK;                                      // the bursts of the jet itself
      exNz[l] += (n - exNz[l]) * nzk; exN2[l] += (exNz[l] - exN2[l]) * nzh;
      if (coarse) y = fill[l].run(y);
      y = edge[l].run(y); if (grMidK > 0) y += grMidK * grMid[l].run(y);
      if (shellK > 0) { const float e = f_abs(shellA[l]); shellE[l] += (e - shellE[l]) * f_min(dt * (e > shellE[l] ? 3000 : 500), 1.0f); const float n = shellNz[l].lp(noise() * nzS * shellE[l] * shellT * f_min(rpm / PV(redline) * 1.5f, 1.3f), f_min(1700 * TAU * dt, 0.7f), 1.3f); shellL[l] += (n - shellL[l]) * f_min(300 * TAU * dt, 1.0f); y += shellB[l] + shellP * (shellA[l] - shellB[l]) + n - shellL[l]; }
      raw[l] = calm(l, (y + exN2[l]) * grain[l].g);
    }
    if (kickL > 0.01f) { const float g = 1 + 1.5f * kickL * kickL; raw[0] *= g; raw[1] *= g; qKick = g; kickL -= kickL * f_min(dt * 11, 1.0f); } else qKick = 1;      // the first beats after a hard change arrive on a full, unburnt pipe and hit much harder
    if (nLine == 2 || PV(exMode) < 0.5f) {
      // Two tailpipes are never at the same distance from you. The far one arrives a little later and a little softer, so the
      // rhythm of each bank stays audible: without this the two banks of a V8 or a V12 cancel out and only the top note is left.
      exFar[farAt] = raw[1]; float far = exFar[(farAt - farN) & 127]; farAt = (farAt + 1) & 127;
      float near = 0.92f - 0.34f * (farG - 0.55f), wide = 0.44f + 0.3f * (farG - 0.55f);
      outEx[0][f] = raw[0] * near + far * wide * farG * 1.4f; outEx[1][f] = raw[0] * wide + far * near * (0.3f + 0.7f * farG);
    } else outEx[0][f] = outEx[1][f] = raw[0] * 0.72f;
    // Three exhausts, three voices, each in a part of the sound of its own, so that even the loudspeaker of a phone tells them apart.
    // As made: the wool in the silencer keeps what is above 500 Hz, and the low notes are left. Valves open: the front of every beat comes out as sharp as it is in the collector,
    // and that is a rasp from 700 Hz up, with less boom under it. Modified: the pipe answers to the engine. The firing note and its octave ring out and climb with the revs, the body of the
    // pipe sings between 400 and 1000 Hz, and the harsh top is gone
    if (pvK >= 0) for (int k = 0; k < 2; k++) {
      float x = outEx[k][f]; const float a = f_abs(x); pvE[k] += (a - pvE[k]) * f_min(dt * (a > pvE[k] ? 2500.0f : 9.0f), 1.0f); const float e = pvE[k] + 1e-9f;
      if (pvK == 1) { const float s = e * f_tanh(EX_A * x / e); pvL[k] += (s - pvL[k]) * f_min(TAU * EX_S * dt, 1.0f); pvB[k] += (x - pvB[k]) * f_min(TAU * 170 * dt, 1.0f); x = pvH[k].run(x - EX_B * pvB[k]) + EX_C * (s - pvL[k]); }
      else if (pvK == 2) {
        const float f1 = f_min(TAU * f_clamp(omega * 0.0795775f * ncyl, 45, 1500) * dt, 0.45f), s = x + EX_D * e * f_tanh(3 * x / e);
        x = pvH[k].run(EX_G * x + EX_H * pvA[k][0].bp(x, f1, 0.42f) + 0.6f * pvA[k][1].bp(x, 2 * f1, 0.42f) + EX_E * pvA[k][2].bp(s, f_min(TAU * EX_P * dt, 0.8f), 0.45f) + EX_F * pvA[k][3].bp(s, f_min(TAU * EX_Q * dt, 0.9f), 0.5f));
      } else x = pvH[k].run(x);
      outEx[k][f] = pvK && diesel ? 2.5f * x : x;      // a diesel rattles so much that a freer pipe must really shout to be heard
    }
    inLp += (qIn * sr * micScale - inLp) * 0.8f; inNz += (noise() * nzS * vIn * 0.3f - inNz) * nik;
    outIn[f] = calm(2, (edge[2].run(inLp) + inNz) * grain[2].g) * qKick;

    // block: cylinder pressure steps, valve seating and gears. Broad and dull: a block is bolted to a car, it does not ring.
    // the cam lays the valves down gently when the engine turns slowly: at idle they must not be heard one by one
    float rr = rpm * 1e-3f; const float seat = f_min(0.028f + 0.022f * rr * rr, 0.12f + 0.10f * rr) * (diesel ? 0.35f + 0.65f * f_step(1.05f, 1.7f, rr) : 1.0f);
    for (int i = 0; i < ncyl; i++) {
      Cyl& c = cyl[i];
      if (prevSeat[i] > 0 && c.liftIn <= 0) tick += (0.75f + 0.25f * noise()) * seat;
      if (rough > 0 && prevSeat[i + MAXCYL] <= 0 && c.liftEx > 0) { const float own = f_min(1900.0f / f_max(omega * 9.5493f, 1), 1.0f); grain[c.line].next(1 + rough * (GR_A * grOut[i] + GR_B * (0.35f + 0.65f * own) * PV(cyclic) * rng.gauss()), rough * sr * 1e-3f * (GR_C * grLate[i] + GR_D * own * PV(cyclic) * rng.gauss())); }      // chance moves a bang by a degree or so, not by a fixed time: what limps at idle is clean at full cry
      if (rough > 0 && prevSeat[i] <= 0 && c.liftIn > 0) grain[2].next(1 + rough * (0.20f * PV(spread) * ODD[(i * 3 + 7) & 15] + 0.07f * PV(cyclic) * rng.gauss()), 0);
      if (prevSeat[i + MAXCYL] > 0 && c.liftEx <= 0) tick += (0.75f + 0.25f * noise()) * seat;
      prevSeat[i] = c.liftIn; prevSeat[i + MAXCYL] = c.liftEx;
    }
    blockLp += (dpSum * 1e-5f * (sr / 48000.0f) - blockLp) * 0.35f;
    blockHp += (blockLp - blockHp) * 0.06f;
    float ex = (blockLp - blockHp) * (diesel ? 1.6f : 5.5f * (1 + GR_E * rough)) + tick * 5.0f; tick *= 0.55f;
    float me = bpm[0].run(ex) * 0.75f + bpm[1].run(ex) * 0.65f + bpm[2].run(ex) * 0.45f + bpm[3].run(ex) * 0.30f + bpm[4].run(ex) * 0.17f + bpm[5].run(ex) * 0.10f;
    if (diesel) { const float y = dieselVoice(th, blockLp); const float low = f_step(1.9f, 1.05f, rr); dSoft += (y - dSoft) * f_min(1 - 0.72f * tame, 1 - 0.70f * low); me += 1.25f * (1 - 0.62f * tame * (1 - D_NEAR * low)) * dSoft; }
    if (PV(gearWhine) > 0 && (mode == 1 || mode == 4)) {
      // gear teeth: a thin line that follows the shafts and leans on the torque
      static const float teeth[8] = {0, 13, 17, 21, 25, 28, 31, 33}; int g = mode == 1 ? curGear : (int)f_clamp(PV(gearNo) < 0 ? 1 : PV(gearNo), 0, 7);
      float sh = mode == 1 ? omega : drvW, tq = f_abs(mode == 1 ? slip : clutchT) / (Vd * ncyl * 1e3f * 100 + 1); meN += (noise() * nzS - meN) * f_min(120 * dt, 1.0f);
      if (g > 0) { for (int k = 0; k < 2; k++) { meP[k] += sh * dt * (k ? 9.7f : teeth[g]); meP[k] = wrap(meP[k]); } float a = PV(gearWhine) * f_sqrt(f_min(tq, 2.0f) + 0.05f) * f_min(sh / 500, 1.6f) * (1 + f_clamp(meN * 8, -0.5f, 0.5f)); me += (f_sinq(meP[0]) + 0.35f * f_sinq(wrap(2 * meP[0])) + 0.5f * f_sinq(meP[1])) * a * 1.4f; }
    }
    if (dogT > 0 && (dogT -= dt) <= 0) { static const float a[4] = {0.9f, 1.0f, 0.8f, 0.45f}; const float hit = dogA * loudest * 0.16f; for (int k = 0; k < 4; k++) dogY[k] += hit * a[k] * (0.8f + 0.4f * rng.uni()); if (curGear == 0 && lockF < 0.5f) omega *= 1 - 0.05f * f_min(dogA, 1.2f); dogA = 0; }
    if (kickT > 0) { kickT = 0; kickL = PV(kick); dogY[0] += loudest * 0.34f * PV(kick); dogY[1] += loudest * 0.10f * PV(kick); }
    if (PV(dogs) > 0 || PV(kick) > 0) { float d = 0; for (int k = 0; k < 4; k++) { const float a = dogX[k], b = dogY[k]; dogX[k] = (a * dogC[k] + b * dogS[k]) * dogD[k]; dogY[k] = (b * dogC[k] - a * dogS[k]) * dogD[k]; d += dogX[k]; } me += d; }
    // Neutral to first: the shafts of the gearbox are still spinning, dragged by the oil of the clutch, and the dogs stop them dead. A heavy knock that the whole bike answers, and a smaller one when the chain takes up its slack
    for (int k = 0; k < 3; k++) if (clT[k] > 0 && (clT[k] -= dt) <= 0) { static const float a[5] = {1.0f, 1.15f, 0.9f, 0.55f, 0.28f}, c[5] = {0.08f, 0.2f, 0.7f, 1.0f, 0.9f}; const float A = f_abs(clA[k]), hit = A * loudest * CLUNK; for (int i = 0; i < 5; i++) clY[i] += hit * (clA[k] < 0 ? c[i] : a[i]) * (0.85f + 0.3f * rng.uni()); if (k == 0 && lockF < 0.5f && running) omega *= 1 - 0.06f * f_min(A, 1.3f); clA[k] = 0; }
    { float d = 0; for (int k = 0; k < 5; k++) { const float a = clX[k], b = clY[k]; clX[k] = (a * clC[k] + b * clS[k]) * clD[k]; clY[k] = (b * clC[k] - a * clS[k]) * clD[k]; d += clX[k]; } me += d; }
    me += starterVoice();
    if (PV(dryClutch) > 0) {
      // plates that run dry and loose: with the clutch open they rattle with the turns of the crank. It is the voice of the old Ducatis standing at the lights
      const float open = (mode == 4 && (curGear == 0 || clutchCap < 20) ? 1.0f : 0.0f) * f_step(600, 1000, rpm) * (1 - f_step(3500, 6500, rpm)), beat = f_sinq(wrap((float)th * 0.0349066f)) + 0.5f * f_sinq(wrap((float)th * 0.0523599f));
      dryN += (open - dryN) * f_min(dt * 12, 1.0f); if (dryN > 1e-3f) { const float e = f_max(beat - 0.55f, 0); dryE += (e - dryE) * f_min(dt * (e > dryE ? 2500.0f : 260.0f), 1.0f); const float q = noise() * nzS; me += (dryV[0].bp(q, TAU * 1650 * dt, 0.35f) + 0.7f * dryV[1].bp(q, f_min(TAU * 2700 * dt, 0.9f), 0.3f)) * dryE * dryN * PV(dryClutch) * loudest * 0.05f; }
    }
    me = calm(3, me);
    // a crank that stands still makes no sound: after the last echo in the pipes nothing is left, not even the hiss of numbers
    if (omega > 1.5f) { stillT = 0; stillG += (1 - stillG) * f_min(dt * 900, 1.0f); } else if ((stillT += dt) > 0.35f) stillG *= 1 - f_min(dt * 9, 1.0f); if (stillG < 1e-4f) stillG = 0;
    outEx[0][f] *= stillG; outEx[1][f] *= stillG; outIn[f] *= stillG; outMe[f] = me; outBo[f] = 0;
    if (forced) { const float x = outEx[clk >> 6 & 1][f] + 0.7f * outIn[f] + 0.45f * me; lvSq += (x * x - lvSq) * f_min(dt * 9, 1.0f); outBo[f] = boostVoice(forced) * stillG * 1.1f; }
    TV(ampEx) += (f_abs(outEx[0][f]) - TV(ampEx)) * dt * 8; TV(ampIn) += (f_abs(outIn[f]) - TV(ampIn)) * dt * 8; TV(ampMe) += (f_abs(me) - TV(ampMe)) * dt * 8;
    if (broken(omega) || broken(cyl[0].p) || broken(raw[0]) || broken(me)) { bad = 1; break; }
  }
  if (bad) { for (int i = 0; i < frames; i++) outEx[0][i] = outEx[1][i] = outIn[i] = outMe[i] = outBo[i] = 0; build(sr, 0); return -1; }
  TV(clutchTq) = clutchT; TV(clutchMax) = clutchCap; TV(lock) = lockF; TV(shake) = f_sqrt(f_max(shake, 0)); TV(shifting) = shiftT > 0 ? 1.0f : 0.0f;
  TV(rpm) = rpmS; TV(theta) = (float)theta; TV(boost) = forced ? (res[rChg].p - pAtm) * 1e-5f : 0;
  TV(turboRpm) = turboW[0] * 9.5493f; TV(wastegate) = wgPos[0]; TV(speed) = wheelV * 3.6f; TV(gear) = (float)curGear; TV(running) = (float)running; TV(cut) = (float)(cut || (limOn && limSkip > 0.3f));
  TV(pop) = popFlash; TV(thr) = thrEff;
  TV(collP) = PV(exMode) > 0.5f ? res[rColl[0]].p * 1e-5f : 1; TV(collT) = PV(exMode) > 0.5f ? res[rColl[0]].T : cyl[0].T;
  return frames;
}

void init() {
  if (!rng.s) rng.s = 2463534242u;
  for (int i = 0; i < P_COUNT; i++) P[i] = P_DEF[i];
  for (int i = 0; i < T_COUNT; i++) T_[i] = 0;
  for (int i = 0; i < MAXCYL; i++) { cylIn[i].bank = 0; cylIn[i].fire = i * 180.0f; cylIn[i].line = cylIn[i].group = 0; }
}
};   // struct Engine

#include "spec.inc"
#include "api.inc"
