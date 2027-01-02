// Every number that describes an engine. X(name, default)
// The web app reads this list at run time through es_param_name(), so adding a line here is enough.
#pragma once
#define EAES_PARAMS \
  X(ncyl, 4) \
  /* bottom end, millimetres */ \
  X(bore, 86) X(stroke, 86) X(rod, 145) X(cr, 10.5) \
  /* cylinder head */ \
  X(nIn, 2) X(nEx, 2) X(dIn, 33) X(dEx, 28) X(headFlow, 1) \
  /* cams: duration measured at 1 mm of lift, centres in crank degrees from overlap TDC */ \
  X(inDur, 210) X(inLift, 9.5) X(inCtr, 110) X(exDur, 208) X(exLift, 9) X(exCtr, 112) X(camShape, 2.3) \
  X(vvt, 0) X(vvtLo, 2000) X(vvtHi, 5500) \
  X(vvl, 0) X(vvlRpm, 5500) X(vvlDur, 35) X(vvlLift, 2.5) \
  /* intake */ \
  X(itb, 0) X(runLen, 380) X(runDia, 40) X(runTaper, 1.1) X(plenVol, 3) X(thrDia, 60) \
  X(ductLen, 450) X(ductDia, 70) X(boxVol, 6) X(filterFlow, 1) \
  /* exhaust */ \
  X(exMode, 1) X(cross, 0) X(priLen, 700) X(priDia, 41) X(priTaper, 1) X(priUneven, 0) X(secLen, 400) X(secDia, 48) \
  X(colLen, 900) X(colDia, 58) X(cat, 1) X(midLen, 900) X(mufType, 0) X(mufVol, 14) X(mufAbs, 0.5) X(tailLen, 500) X(tailDia, 55) X(tailTaper, 1) X(pipeGap, 0.4) X(edge, 1) \
  /* forced induction: 0 none, 1 turbo, 2 roots, 3 centrifugal */ \
  X(forced, 0) X(boost, 0.8) X(boostTop, 0) X(boostFrom, 0.55) X(compDia, 50) X(turbArea, 5) X(turboJ, 2.5) X(icEff, 0.75) X(scRatio, 2) X(scDisp, 1) X(scKind, 1) X(bov, 1) X(turboVol, 1) X(antilag, 0) \
  /* fuel: 0 petrol, 1 E85, 2 diesel, 3 methanol */ \
  X(fuel, 0) X(ron, 98) X(lamIdle, 1) X(lamPart, 1) X(lamFull, 0.88) \
  /* ignition: ignAuto 1 = best torque with knock control */ \
  X(ignAuto, 1) X(ca50, 8) X(advLow, 12) X(advMid, 28) X(advHigh, 34) X(advVac, 10) X(burnRate, 1) X(cyclic, 1) X(spread, 1) \
  /* control unit */ \
  X(redline, 6800) X(limiter, 0) X(limHz, 18) X(idle, 850) X(pops, 0.2) X(loud, 1) X(fuelCut, 1) \
  /* mechanics */ \
  X(friction, 1) X(inertia, 0.12) \
  /* electric motor: with evKw above zero no combustion engine drives the car. Peak power, peak torque, pole pairs, teeth of the pinion, switching frequency of the inverter */ \
  X(evKw, 0) X(evNm, 0) X(evPoles, 4) X(evTeeth, 25) X(evPwm, 9000) X(evSound, 0) X(evTone, 1) X(evAmt, 1) X(evWhine, 1) X(evSeed, 1) \
  /* order of the second pair of gears, short gear of a two-speed rear axle (times the long one, 0 none), road and wind in the cabin, red line and gears of the engine heard through the loudspeakers (evSound 4) */ \
  X(evMesh, 8.5) X(evLow, 0) X(evRoad, 1) X(evHush, 0.4) X(evRed, 0) X(evGears, 0) \
  /* environment */ \
  X(ambT, 293) X(ambP, 1.013) \
  /* numerics */ \
  X(cellMm, 32) \
  /* vehicle */ \
  X(mass, 1250) X(cda, 0.62) X(wheelR, 0.31) X(finalG, 3.9) X(g1, 3.4) X(g2, 2.1) X(g3, 1.45) X(g4, 1.1) X(g5, 0.88) X(g6, 0.73) X(g7, 0) X(g8, 0) X(gears, 6) X(shiftKind, 0) X(shiftMs, 90) \
  /* live controls */ \
  X(throttle, 0) X(ignition, 1) X(starter, 0) X(mode, 0) X(gear, 0) X(brake, 0) X(holdRpm, 3000) X(clutchIn, 0) X(load, 0) X(loadJ, 0) \
  /* what a game knows about the car (eaes_update) */ \
  X(driveW, 0) X(clutchPed, 0) X(assist, 1) X(torqueCut, 0) X(revLimit, 0) X(ram, 0) X(gearNo, 0) X(gearWhine, 0) \
  /* milliseconds of a change down when it is not like the one up (a bike with a quickshifter only for going up), two gears ready at once (MotoGP since 2011), how hard the change bites, how loud the dogs of the gearbox are, dry clutch */ \
  X(shiftDn, 0) X(seamless, 0) X(kick, 0) X(dogs, 0) X(dryClutch, 0) \
  /* traction control inside the engine: most torque allowed right now (0 none), speed at which the clutch may slip off the line, how much of the job is done by skipping sparks */ \
  X(torqueMax, 0) X(slipRpm, 0) X(tcBite, 0) \
  /* how it is started: 0 no sound, 1 modern starter with a reduction gear, 2 old direct starter, 3 motorcycle, 4 belt of a mild hybrid, 5 the machine a mechanic holds behind a racing car. Its loudness, turns of the crank before it fires, loudness of the fuel pump when the key goes on */ \
  X(stKind, 1) X(stVol, 1) X(stTurns, 2.5) X(prime, 0.5) /* the voice of the exhaust: 0 as made, 1 valves open, 2 modified */ X(pipeKind, 0)
