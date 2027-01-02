# EAEngineSim in your game

An engine for car games. You give it the numbers of an engine; every frame your car tells it what it is doing (throttle, gear, wheel speed, slip, load, air) and it answers with torque at the wheels, revs, consumption, flames, and the sound. Everything comes from one simulation, so what you hear is what pushes the car. No recordings, no licences to clear.

```
your game                                         EAEngineSim
  driver       throttle, clutch, gear      ─┐
  wheels       speed, slip, load            ├──▶  gas, combustion, turbo, crankshaft, clutch
  aerodynamics air speed, downforce         │              │                    │
  weather      temperature, pressure       ─┘              ▼                    ▼
  wheels, body, camera, controller  ◀──  torque, inertia, revs, fuel, flames   sound
```

| You have | Use |
| --- | --- |
| C, C++, Unreal, Godot, anything that calls C | `core/eaenginesim.h` |
| Unity | `unity/EAEngineSim.cs` and the library |
| A browser game | `docs/js/game.js` |
| Any game engine, no code to compile | WAV loops exported from the page |

## C and C++

Add `core/eaenginesim.cpp` to your project and include `eaenginesim.h`. It needs C++17 and nothing else.

```c
#include "eaenginesim.h"

eaes_engine* e = eaes_create(48000, EAES_MEDIUM);
eaes_load_car(e, "ferrari-812-superfast");
eaes_start(e);

// every frame: what the car is doing...
eaes_input in; eaes_input_init(&in);          // sensible values for whatever you leave out
in.throttle    = pedal;                             // 0..1
in.gear        = gear;                              // -1, 0, 1, 2...
in.gear_ratio  = gearbox[gear] * final_drive;
in.wheel_speed = wheels;                            // driven wheels, rad/s
in.air_speed   = speed + head_wind;                 // m/s
eaes_update(e, &in);

// ...and what the engine does to the car
eaes_output out; eaes_get_output(e, &out);
wheels = eaes_step_wheels(&out, wheels, torque_of_tyres_and_brakes, wheel_inertia, dt);

// audio callback
eaes_render(e, buffer, frames, 2);               // interleaved, about -1..1
```

`examples/render.cpp` is a complete car in forty lines: weight, tyres that slide, drag, downforce, six gears.

### What each input changes

| Input | What it does |
| --- | --- |
| `wheel_speed`, `gear_ratio` | The engine is tied to the wheels by a clutch with springs. Wheelspin makes the revs jump, a locked wheel drags them down, a bump that lightens the wheels is heard. |
| `clutch`, `gear`, `assist` | With `assist` the clutch slips off the line and never stalls, and a change of `gear` is carried out the way that car does it (see Gearboxes). Set it to 0 and the driver does everything, stalling included. |
| `torque_cut` | Skips a share of the explosions, right now. For traction control: quicker than the throttle, and you hear it. |
| `torque_max` | The most torque the tyre can hold, at the crank, in Nm. The engine keeps itself under it with the gas and the spark (`tcBite` says how): a traction control that works inside the audio step, smoother than one that runs once a frame. 0 is off. |
| `clutch_rpm` | The speed at which the clutch slips off the line while `torque_max` is on. 0 leaves it to the engine. |
| `rev_limit` | A lower rev limit for as long as you want: launch control with the clutch pressed, pit lane limiter, an engine that is overheating. 0 is the engine's own. |
| `air_speed` | Pushes a little more air into the intake. |
| `air_temperature`, `air_pressure` | Thin mountain air: less power, a different voice, more work for the turbo. |

### Starting

`eaes_start(e)` does everything: starter, first fire, idle. If the player has a key in his hand, give it to him:

```c
eaes_ignition(e, 1);      /* key on: the fuel pump primes */
eaes_starter(e, 1);       /* held: the starter turns, out.rpm is about 150 to 300 */
eaes_starter(e, 0);       /* let go. Too soon, and it does not start */
eaes_ignition(e, 0);      /* off */
```

`state.running` tells when it has caught. In Unity: `Ignition(bool)` and `Starter(bool)`. In JavaScript: `e.ignition(true)` and `e.starter(true)`.

### Gearboxes

The cars of the list know their own gearbox. For yours, set two numbers:

| `eaes_set_param(e, "shiftKind", x)` | How it changes |
| --- | --- |
| 0 | Two clutches, a robot or a sequential: spark off until the engine has come down to the new gear. On the way down the clutch opens and a blip throws the revs a little past the new gear. |
| 1 | Automatic with a torque converter: less gas, and the clutches never let go. No pause, no bang. |
| 2 | By hand: gas off, clutch down, lever, clutch up, gas on. |

`"shiftMs"` is how long it takes, 30 to 1500 ms. While it lasts `out.shifting` is 1: wait for the end before asking for another gear.

More numbers, all optional:

| Parameter | What it does |
| --- | --- |
| `shiftDn` | Time of a change down, if it differs from the one up. Above 120 ms it is done by hand. |
| `seamless` | 1: the next gear is in before the last one leaves. Hardly any pause. |
| `kick` | 0 to 1: how violent the change is. Crack from the exhaust, thump through the body, a clutch that bites. |
| `dogs` | How loud the gear goes in: about 0.7 to 1.3 on a motorcycle, 0.6 in a racing box, 0.4 by hand, 0.2 with two clutches. |
| `dryClutch` | The rattle of a dry clutch when it is open. |
| `tcBite` | How much of the traction control you hear. Under 0.5, as on a road bike, it only closes the plates and delays the spark; above, it also skips explosions, as in racing. |
| `stKind` | The starter: 0 silent, 1 modern, 2 old and direct, 3 motorcycle, 4 belt of a mild hybrid, 5 external, for racing. |
| `stVol`, `prime` | Loudness of the starter and of the fuel pump. |
| `stTurns` | Turns of the crank before it fires. |

### Moving the wheels

`eaes_step_wheels()` moves the driven wheels with the engine attached to them. It stays steady when the clutch bites and when the audio thread answers late: in `tests/test.cpp` a 911 GT3 RS and a Chiron reach 100 km/h in the same time, within 8 %, from 240 down to 15 frames a second and with answers up to 40 ms old.

If your wheels belong to a physics engine that only accepts a torque, use `eaes_wheel_torque()`. It works from 60 steps a second up; below that prefer the first one.

### Your own engines

From the data sheet. What makers do not publish (cams, ducts, turbine) is found by the library, until the simulated engine gives the declared figures:

```c
eaes_spec s; eaes_spec_init(&s);
s.layout = "v8f";                                   // or cylinders, bank_angle, firing
s.bore_mm = 94; s.stroke_mm = 81; s.compression = 12.5f; s.redline_rpm = 9000;
s.power_kw = 419; s.power_rpm = 9000; s.torque_nm = 540; s.torque_rpm = 6000;
s.place = EAES_MID;
float error = eaes_load_spec(e, &s);             // largest gap left: 0.01 is 1 %
```

Tried on 95 engines, from a 125 cc scooter to a 13-litre truck and a V10 of Formula 1: half of them end within 0.9 % of the declared figures, 80 within 3 %, the worst at 13 %. It takes about three seconds, so do it once (`examples/from_data.cpp`), keep `eaes_save_text()`, and load that in the game with `eaes_load_text()`.

Or build it by ear on the page: Sound tab, "Engine file".

### More

**Only the engine.** Tyres, wind, road and gearbox noise are not in the sound: they belong to your game. Downforce, drag and grip still reach the engine through `wheel_speed`: your car slows down or grips more, and the revs follow.

**3D sound.** `eaes_render_stems()` gives exhaust, intake, engine block and boost apart, in mono.

**Turbo and supercharger.** They have a source of their own, `EAES_BOOST`: breath, blow-off and flutter of a turbo, whine of a supercharger. At steady full gas a turbo stays well below the engine; you hear it while the pressure builds and when the foot comes off the pedal. A diesel has no throttle and no such valve, so there it is only a soft sigh. `eaes_set_mix(e, EAES_BOOST, 1.5f)` raises it, 0 takes it away. `eaes_set_param(e, "bov", x)` chooses the blow-off valve: 0 none (it flutters), 1 back into the intake, 2 to the open air. `"scKind"` chooses the supercharger: 0 three lobes, 1 four twisted lobes, 2 twin screw, 3 spiral, 4 impeller. It changes the voice, not the power.

**Effects.** The output carries `flame` (jumps up when unburnt fuel goes off in the exhaust), `exhaust_temp_c`, `shake_nm` and `firing_hz` for rumble and camera, `fuel_g_s`, `limiter`, `knock`.

**Exhaust.** `eaes_set_exhaust(e, 0..2)`: as the factory made it (civil and deep), valves open (raw, with a rasp from 700 Hz up), modified (equal pipes, X, tuned to the firing note: full, loud, without the harsh top). It can be changed while the engine runs: the gas in pipes and cylinders is kept, so the revs do not jump. In the browser it is `engine.exhaust('stock' | 'open' | 'tuned')`.

**Electric cars.** They are in the list like the others and answer the same calls: one gear, no idle, `clutch_lock` always 1, negative torque when the foot is off the pedal. For a motor of your own set `evKw`, `evNm`, `redline`, `evPoles` and `evTeeth`. `evMesh` is the order of the second pair of gears, `evLow` the short gear of a two-speed rear axle. Road and wind come out on the intake channel: leave it out of your mix, or set `evRoad` to 0, if your game has its own. `evSound` chooses the added sound (0 none, 1 reactor, 2 choir, 3 turbine, 4 a real combustion engine described by the usual parameters, with `evRed` as its red line and `evGears` virtual gears, 5 howling gears, 6 hover, 7 warp, 8 endless climb, 9 pulse), `evHush` how well the cabin is wrapped (0 to 1: less motor and road), `evTone` its pitch, `evAmt` how much of it, `evWhine` how much of the machine, `evSeed` what makes this machine different from the others.

**Rev limiter.** It beats by itself in the loop. `eaes_set_param(e, "limiter", 0..2)` chooses gentle, fast or hard, `"limHz"` the rhythm. If you use `eaes_set_rpm()`, let the revs go a little past `redline` to hear it. While it works, everything above 3 kHz is turned down a little, because burns that late and that hard would hurt in headphones.

**Tone.** `"edge"` (0 to 2) sharpens or softens the voice, `"cyclic"` makes it more or less regular from one bang to the next, `"spread"` makes the cylinders more or less alike: 0 is a perfect engine, 1 a real one, 2 a tired one.

**Only the sound.** If your car already has an engine model, skip the loop: `eaes_set_throttle()` and `eaes_set_rpm()` every frame. `eaes_measure_torque()` gives the torque curve, so that the car drives the way it sounds.

**Threads.** Call everything from the game thread, and render from the audio thread. Time passes only when you render: with the sound off call `eaes_render(e, NULL, frames, 2)`. While an engine is being swapped the render call returns silence for a few milliseconds.

### How much it costs

Engines one core can run at the same time, measured with `render --bench` on a 2.6 GHz Xeon server, built with AVX2:

| | High | Medium | Low |
| --- | --- | --- | --- |
| Four cylinders (Fiat Panda) | 9 | 24 | 40 |
| Six cylinders (911 GT3 RS) | 7 | 17 | 28 |
| Twelve cylinders (812 Superfast) | 4 | 10 | 17 |

Torque is the same at every level. What changes is the detail above a few kilohertz. A good rule: high for the player's car, medium for the cars nearby, low for the rest, recorded loops far away. `eaes_set_quality()` can be called while the engine runs.

An engine takes about 200 KB of memory. The library with its 669 cars and bikes is about 610 KB.

### Build and try

```
cmake -B build && cmake --build build --config Release
build/render ferrari-812-superfast drive.wav     # start, blips, full throttle through the gears
build/render                                     # list of the cars
build/render --bench                             # speed of this computer
```

On Windows use the ClangCL toolset (`cmake -B build -T ClangCL`). The plain Microsoft compiler gets a version without vector instructions, about four times slower.

## Unity

1. Build the library: `cmake -B build -DEAES_SHARED=ON && cmake --build build --config Release`. For iOS leave out `EAES_SHARED` and build `libeaenginesim.a` with your iOS toolchain.
2. Copy it to `Assets/Plugins`, and `unity/EAEngineSim.cs` to `Assets`.
3. Put the script on an object with an AudioSource and choose a car. The top of the script shows the ten lines to write in `FixedUpdate` with wheel colliders.

## Unreal

Add the files in `core/` to your module (`eaenginesim.cpp` is the only one to compile), and call `eaes_render()` from `OnGenerateAudio` of a `USynthComponent`.

## Browser

```js
import { createEngine, fromData, Car, carFrom, specOf } from './js/game.js';

const e = await createEngine(audioContext, 'porsche-911-gt3-rs');   // or the text of an engine file, or await fromData({ ... })
e.connect(audioContext.destination);
e.mix({ boost: 1.3 });                       // a little more turbo
e.start();

const p = specOf('porsche-911-gt3-rs').params;
const car = new Car(carFrom(p, { drive: 'rwd', place: 'rear' }, { powerAt: 8500, torque: 465, cla: 2.2 }));      // or the car you already have

// every frame
car.step(dt, e.output, { throttle, brake });
e.update(car.input(throttle));
```

Copy `docs/js/` with it. Each engine runs in the audio thread, so a slow frame does not break the sound. `car.js` is a small car with tyres, drag, downforce, a gearbox, traction control and launch control; `car.up()` and `car.down()` move the lever, from neutral to the last gear, and work in automatic too (`car.automatic = false` for a manual one). `car.to(0)` is neutral, `car.to(3)` third. `box` (`dct`, `amt`, `seq`, `auto`, `manual`, `cvt`) and `shiftTime` decide how it changes and how it leaves: `car.launchRpm()` is the speed the launch control holds, `launchAt` sets it by hand. `car.timer` keeps 0-100, 0-200 and 400 m. `tools/check-drive.mjs` drives every car of the list with it. With your own car, call `e.update({ throttle, gear, gearRatio, wheelSpeed, ... })` and move the wheels with `stepWheels()`. `e.exhaust`, `e.intake`, `e.mechanical` and `e.boost` are separate outputs for `PannerNode`. Several engines add up: lower each one, or put a compressor at the end.

On a motorcycle `car.js` has the electronics too. Set them on the car at any time: `car.slide` (traction) and `car.lift` (wheelie) from 0 to 3, `car.engine` (engine braking) and `car.map` from 1 to 3, `car.pit` true or false. `car.hole` is `'front'`, `'both'` or `''` and `car.low` true or false: what the suspension can do; `car.ride()` latches it down or lets it up. Read back `car.nose` (how high the front wheel is, in radians), `car.fork` and `car.tail` (0 open, 1 pressed down), `car.working` (`'slide'`, `'lift'`, `'hand'` or nothing) and `car.thump` (how hard the front wheel has just come down) to draw it. `aidsOf(car)` in `cars.js` says what each motorcycle has.

## WAV loops

The Sound tab makes a zip with eight speeds, throttle on and off, and a `loops.json` that lists them. For each frame find the two speeds around the current revs, play both with `playbackRate = rpm / loop.rpm`, and crossfade between them and between on and off.

## What has been tested

`tests/test.cpp` runs on Linux with GCC and Clang, also with the address, undefined-behaviour and thread sanitizers: all 669 cars and bikes at the three levels, the loop at different frame rates and delays, impossible inputs, engines from data, game and audio on different threads. `tools/check-drive.mjs` drives the cars with the gearbox of `car.js` and checks that the clutch never stays open. The browser module has been run in Chromium. A GitHub Action builds and checks the library on Linux, Mac and Windows at every push.

The Unity script and the Unreal steps have not been run in those programs yet: please open an issue if something does not fit.

## Licence

MIT: free in commercial games too, keep the copyright notice. The names of the cars belong to their makers. In a game you publish, use your own names unless you have a licence for the real ones.
