# EAEngineSim

**Extremely Accurate Engine Sim.** Build a combustion engine, start it, and hear it. In the browser, on a phone or a computer, with nothing to install.

[Use it in a game](SDK.md)

![A Lamborghini Huracán V10 in expert mode, with the pressure waves shown in the pipes](media/expert.png)

The sound is not a recording. EAEngineSim simulates the gas in the cylinders and in every pipe 48,000 times a second, and what you hear is the pressure leaving the exhaust and the intake.

It is also an engine for car games: the game says what the car is doing, EAEngineSim gives back the torque at the wheels and the sound.

## Real cars

669 of them, from 102 makes and from 1908 to 2027: cars, MotoGP bikes, road motorcycles and electric cars. Search them by name, make, year or kind of engine, or combine the filters: fuel, air, cylinders, shape, drive, gearbox, year and power.

- **Supercars**: Ferrari Monza SP2, 812 Superfast and Competizione, Daytona SP3, F40, LaFerrari and F80, Porsche 911 GT3 RS and Carrera GT, Lamborghini Miura, Aventador SVJ and Temerario, McLaren F1, GMA T.50, Aston Martin Valkyrie, Koenigsegg, Pagani, the V16 of the Bugatti Tourbillon.
- **Everyday cars**: small petrol engines, diesels and hybrids of the big makers, pick-ups, vans, and two trucks.
- **Classics**: Alfa Giulia GTA, Lancia Stratos, Jaguar E-Type, Mercedes 300 SL, the Italian small cars, the American V8s of the sixties, the Japanese turbos of the nineties, up to the Ford Model T.
- **Racing cars**: Formula 1 from the Alfa 159 to the V6 of the Mercedes W11, Le Mans, Group B, DTM, WRC, Can-Am, NASCAR.
- **Motorcycles**: Ducati Panigale V4 and 916, Yamaha R1, MT-07 and MT-09, BMW S 1000 RR and R 1250 GS, Honda CB750 Four and Gold Wing, Kawasaki H2, Hayabusa, Triumph, KTM, Harley-Davidson, Royal Enfield, Vespa.
- **Electric cars**: Tesla, Porsche Taycan, Rimac Nevera, Ioniq 5 N, Lucid, the small Fiat, Renault and Mini. An electric motor has its own model in the core (`evKw`, `evNm`): full torque from standstill, constant power above, braking on lift-off. In front there is a spaceship, different in every car: reactor, choir, turbine, hover, warp, endless climb, pulse. These are our own inventions, not what the makers play. Behind it is the real machine, gears, magnets, road and wind, as loud as the sound deadening of that car lets it be (`evHush`): almost nothing in a Mercedes EQS, everything in a Dacia Spring. *Motor only* takes the spaceship away. The Taycan and the e-tron GT change gear at the back; the Ioniq 5 N and the Abarth 500e play a petrol engine, and here it is one: the turbo fours of the i30 N and of the 595, simulated in full. Balance of the real layers after Swart, Bekker and Bienert, *Electric vehicle sound stimuli data and enhancements*, Data in Brief 21, 2018.
- **MotoGP**: 19 bikes from the first 990 cc four-strokes to the 850 of 2027. Ducati Desmosedici, Honda RC211V with five cylinders, RC212V and RC213V, Yamaha YZR-M1 in line and V4, Suzuki GSX-RR, Kawasaki ZX-RR, Aprilia Cube and RS-GP, KTM RC16. Each has its own gaps between the bangs, which is what makes a screamer scream and a big bang growl. On the road they have wheelie control, a quick or seamless gearbox and a launch at about 10,000 rpm.

Bore, stroke, compression, rev limit, power and torque are the published figures. The numbers makers do not publish are found by a calibration program (`tools/fit-cars.mjs`) that runs each engine on the dyno until it gives the declared power and torque. On average it ends up within 0.7% of the power and 1% of the torque; the worst car is 4.9% off. Between those two points the curve is EAEngineSim's own.

The figures of 48 models were compared with public sources (the list is `CHECKED` in `docs/js/cars.js`). The others were written from memory: if you find a mistake, open an issue or change the line. A few are estimates, because nobody published them: bore and stroke of the Bugatti Tourbillon and of the Aston Martin Valkyrie, the engines of the Formula 1 cars from 1992 on, and much of the MotoGP bikes: torque, rev limit and compression are nearly always estimated, and so are the firing orders of the V4s, except the Ducati GP4. The Honda V5 is the best documented. Layouts are simplified in four cases: the Bugatti W16 is a V16, the Bentley W12 a V12, the narrow VR6 of the Golf R32 and Corrado an inline six, the narrow V4 of the Lancia Fulvia an inline four. Rotary cars such as the Mazda RX-7 are missing, because EAEngineSim has no rotary engine yet, and so are the 500 cc Grand Prix bikes, because it has no two-stroke.

![The list of cars](media/cars.png)

## Two ways to build

**Simple.** Choose the cylinders, the size, the character, how it breathes, the exhaust, where the engine sits and the fuel. The designer works out the other eighty numbers, so the engine always runs. The dyno then says in plain words what is wrong and offers to fix it. If you have the data of a real engine, write its power, torque, bore and stroke: the simulation finds what the maker does not say.

**Expert.** Every number is open: bore, stroke, valves, cam timing, runner and header lengths, turbo size, mixture, ignition map, limiter. You can make your own layout, up to 16 cylinders, with any firing order and uneven gaps. The crankshaft is worked out for you.

In both modes you get a dyno, a road, undo, a garage, and a link that holds the whole engine. There is no animated engine to look at: the processor of your phone works for the sound.

## The cockpit

![A Golf GTI waiting for its key, a Ducati Panigale and an electric car being driven, on a phone](media/phone.png)

Everything that controls a running engine is under your thumbs and never scrolls away. On a phone there are three rooms, **Drive**, **Engine** and **Tests**, and the pedals, the key and the gears stay where they are in all of them. On a computer the three are side by side.

- **Always the same place for everything**: the instruments on top, the key or the button below them, the gears under it, a pedal for each thumb.
- **The instruments follow the vehicle.** Chrome dials before 1975, orange light in the eighties, a big rev counter in the middle for sports cars, green digits for an S2000, a grey crystal display or a wide bar for motorcycles, shift lights and a huge gear for racing cars, screens for modern cars, kilowatts for electric ones. The scales are the vehicle's own, with its red line and its top speed. They are families drawn for this project, by age and kind, not copies of any maker's cluster.
- **A real key.** Older and simpler cars, and motorcycles, have a lock with a key in it. Drag it to the right, or press and hold: Off, Ignition, On, then Start against a spring. It comes back by itself when you let go. Modern cars and electric ones have a button.
- **Motorcycles have a handlebar**: a grip to roll, a lever to squeeze, both pulled down with the thumb, and the top of the fork with the key between them.
- **And its switches, in the colours riders use**: engine braking (EB), traction control (TC), power map (MAP), pit lane limiter (PIT), wheelie control (AW), launch control (LC), ride height (RIDE). Each shows its value and lights up while it works. A motorcycle has only what the real one has: a CB750 has none, a BMW S 1000 RR all but the last. Which one has what was checked with the makers for the S 1000 RR, the Hayabusa and the Panigale; the rest is from memory (`AIDS` in `docs/js/cars.js`).
- **What you change while driving** is right there: exhaust (or the voice of an electric car), automatic or manual gears, traction control, launch control.

## On the road

![The 911 GT3 RS on the road: conditions on the left, the engine's answer on the right](media/road.png)

In a car brake and gas are two equal pedals: the higher you press, the more you ask. Use them together, with two thumbs, from the keyboard or with a gamepad.

- + goes up from neutral to first and on, − comes back; it reaches neutral only when the car is almost still. Press the gear number to go to neutral.
- Every car changes gear the way its kind of gearbox does. The times are typical of each kind, not measured car by car. A twin clutch takes 150 to 240 ms, a single-clutch robot 170 to 700, a racing sequential 60. An automatic with a torque converter slides from one gear to the next without letting go. By hand the foot lifts, the lever moves, the gas comes back: from a quarter of a second in a racing car to six tenths in a car of the Sixties.
- Every engine starts like the real one. Modern cars have a button; older and simpler ones, and motorcycles, a key: Ignition, On (relays click, the fuel pump primes) and Start, held until the engine runs. Let go too soon and it does not start. Which car has which was written from memory, by make, class and year.
- The starter is simulated too: the slam of the solenoid, then the engine turned over against its own compression: every piston that goes over the top kicks the block, and a breath of air goes through the ports. The motor runs up, every piston pulls its note down and lets it spring back, no two cylinders seal alike, and when the engine catches the free wheel lets it race for a moment. The gears of the starter hum behind it, swelling and sinking with every piston. A cold engine turns at about 190 rpm, an old one at 150, a motorcycle at 240. It was set against published recordings of a V8 van, a Renault, a VW Polo and a Yamaha, by comparing their spectra; no recording is included. There are four of them, a modern one with a reduction gear, the old direct one, the one of a motorcycle and the external one of racing cars, and the fuel pump that primes when the key goes on.
- Hard changes are hard. Sports cars with a single or a twin clutch give the spark back on a full pipe: a crack from the exhaust and a thump through the body, strongest on the Lamborghinis, the Audi R8 and the BMW M5 V10 (`kick` in the library).
- Motorcycles have gearboxes of their own: seamless on the modern MotoGP bikes, racing quickshifter, quickshifter both ways or only up, and by foot with the clutch. You hear the dogs engage, the heavy clunk from neutral to first, and the dry clutch of the old Ducatis. The ratios of 5 bikes come from makers' documents, those of the others are from memory.
- The Kawasaki Ninja H2 chirps when you close the gas and between gears, as the air turns back through its supercharger.
- The automatic mode watches your foot: a light one changes early, a heavy one near the red line, and under braking it goes down with a blip. − and + work in automatic too; after a few seconds it goes back to choosing by itself. A lower gear that would over-rev the engine waits until the car is slow enough.
- Traction control lets the tyres slide just enough to pull at their best, instead of stopping the car. On motorcycles it lives in the engine: a road bike closes the throttle plates and delays the spark, without missing a beat; a MotoGP bike also skips sparks in a regular beat, and you hear it stutter.
- Motorcycles lift the front wheel. Wheelie control has three steps, from a low wheelie to none; switched off, it is the rider who shuts the gas when the front gets too high. The outline on the display shows the angle and how far fork and back are pressed down.
- MotoGP bikes from 2020 to 2026 can latch the suspension down before a start, and lower the back again out of a corner (RIDE). The weight sits lower, the front lifts later: about a quarter of a second less to 100 km/h here. Braking hard lets it go. Every ride height device is forbidden from 2027, so the 850 does not have it.
- The pit lane limiter holds 60 km/h in any gear, on the limiter, with the sound that goes with it.
- Exhaust, three voices, each in a part of the sound of its own: **Factory** is civil and deep, because the wool of the silencer keeps what is above 500 Hz; **Open** is raw, every beat leaves as sharp as it is in the collector, with a rasp from 700 Hz up and less boom under it; **Modified** sings, pipes of equal length, the two banks joined in an X, the firing note and its octave climbing with the revs and a full voice between 400 and 1000 Hz, without the harsh top. Open and Modified are also clearly louder than Factory. Switch it while the engine runs: the gas already in the pipes and in the cylinders stays there, so the revs do not move. In the library it is `eaes_set_exhaust()`.
- TC switches the traction control off: the wheels spin and the engine runs up to its limiter. In first, standing still, with the foot to the floor the clutch is simply dropped at high revs. Standing still, brake and gas together make a burnout. The squeal of the tyres belongs to this page only (`tyres.js`, volume in the Road tab; the recording is "Car tire squeal skid loop" by audible-edge, Tom Haigh, [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/), from [OpenGameArt](https://opengameart.org/content/car-tire-squeal-skid-loop)): the engine library makes engine sound and nothing else.
- Launch control: standing still, brake and gas together, then release the brake. Or one tap on Launch and one on Go. Each car leaves in its own way: the speed of the engine depends on torque, weight, grip and driven wheels, from under 2,000 rpm for a diesel to about 10,000 for a MotoGP bike. Twin clutches and robots hold it electronically, a manual is held by foot and wavers a little, an automatic pushes against its own brakes. The stopwatch gives 0-100, 0-200 and 400 metres.
- Choose tarmac, wet, gravel, grass or snow, the wind, the altitude, and drive in a tunnel.

| Keys | |
| --- | --- |
| W or ↑ | gas |
| S or ↓ | brake |
| E / Q | gear up / down |
| N, 1 to 8 | neutral, or straight to a gear |
| M | automatic or manual gearbox |
| L | launch control |
| Space | start and stop; with a key, hold it to turn the key all the way |

## What is simulated

- Clutch with its springs, five kinds of gearbox, wheels that can spin, drag, downforce, altitude: the revs come from all of these together.
- Sound: loud waves run faster than quiet ones, so every bang leaves the pipe with a steep front: that is the rasp of an engine working hard. Every cylinder is a little different from the others, and the two tailpipes are not at the same distance from you. The timbre was compared with recordings of real cars, which are not part of the project; the background noise is far lower than theirs.
- Ordinary engines: with three, four or five cylinders every bang is heard on its own, and no two are alike. Some arrive a little louder, a little later, because their pipe is longer or its bend tighter. That is the growl of an everyday car; without it a four only hums. How much they differ, and how much of them a closed silencer lets through, was set by comparing with a real four-cylinder.
- Diesels: the low growl of a block pushed by very high pressures, the knocks of combustion on top, and around them the rest of the metal, injectors, pump, valves and gears, dozens of small blows in every cycle. The exhaust goes through a filter and only its lowest part gets out.
- Rev limiter: gentle (closes the air and holds the revs), fast beat or hard bangs, at the rhythm you like. In the catalogue it changes from car to car.
- Cylinders: single-zone thermodynamics, heat loss (Woschni), burn (Wiebe), knock (Livengood-Wu with the Douaud-Eyzat delay), auto-ignition for diesel, differences from one cycle to the next.
- Pipes: one-dimensional compressible flow (Euler equations, MUSCL-Hancock with an HLL flux). Header and runner lengths really tune the engine, and really change the sound.
- Turbochargers with shaft inertia, wastegate, blow-off valve and surge; superchargers with rotors or with an impeller. Each has its own voice, on its own channel. A turbo is air before it is a note: a breath that swells while the pressure builds, with the wheel climbing inside it, and when you lift a "stu", because the air turns back through the wheel for an instant before the valve lets it go. The old turbos that had no valve flutter: stu-tu-tu, lower and slower as the wheel stops. Superchargers come in five kinds: three lobes rasp, four twisted ones sing, a twin screw screams, a spiral hums, an impeller whistles; the whine drops as soon as you lift, when the bypass opens. How loud they are is a choice.
- Control unit: idle control, knock retard, limiter, overrun fuel cut, pops from unburnt mixture in a hot exhaust.

The curves are believable, not certified. A 1.6 litre petrol engine made with the default choices gives about 150 hp, 14 bar of mean effective pressure and 230 to 250 g/kWh. Use EAEngineSim to learn and to have fun, not to design a real engine.

Not there yet: two-strokes, rotary engines, compound turbos.

## For game developers

EAEngineSim is also a library, in C, C++, Unity or the browser. Every frame the car tells the engine what it is doing and the engine answers. Wheelspin, downforce, wind and altitude change the revs, and so the sound, with nothing to record. What comes out is the engine and nothing else: tyres, wind and road noise belong to your game.

```c
eaes_engine* e = eaes_create(48000, EAES_MEDIUM);
eaes_load_car(e, "ferrari-812-superfast");
eaes_start(e);

// every frame: what the car is doing...
in.throttle = pedal; in.gear = gear; in.gear_ratio = ratio; in.wheel_speed = wheels;
in.air_speed = speed;
eaes_update(e, &in);
// ...and what the engine does to the car
eaes_get_output(e, &out);
wheels = eaes_step_wheels(&out, wheels, tyres_torque, inertia, dt);

// audio callback
eaes_render(e, buffer, frames, 2);
```

The Road tab of the page is exactly this loop, with the numbers that go back and forth.

The 669 cars and bikes are built in. For an engine of your own the data sheet is enough: `eaes_load_spec()` finds the rest.

One file to compile, no dependencies, three quality levels, from 4 to 40 engines on one core of a 2.6 GHz server. If you prefer recordings, the Sound tab exports WAV loops. Everything is in [SDK.md](SDK.md).

## Run it on your computer

```
cd docs
python3 -m http.server
```

Then open http://localhost:8000. Opening `index.html` directly does not work, because browsers block modules from local files.

## Change the simulation

The core is in `core/eaenginesim.cpp` and has no dependencies. After a change, rebuild it (on a Mac: `brew install llvm lld`):

```
core/build.sh
node core/bench.mjs
```

`bench.mjs` runs a dozen engines and prints their dyno sheets.

`tests/` holds the checks of the library, and `tools/check-design.mjs` makes sure that the page and the library design the same engine.

To add a car: one line in `docs/js/cars.js`, then `node tools/fit-cars.mjs <id>` and `node tools/make-cars.mjs`.

| Folder | What is inside |
| --- | --- |
| `core/` | the simulation, in C++, and `eaenginesim.h` for games |
| `examples/` | a program that renders a drive to a WAV file |
| `unity/` | the script for Unity |
| `tools/` | calibration of the cars |
| `docs/` | the site, served as it is by GitHub Pages |
| `docs/js/designer.js` | the rules that turn six choices into a complete engine |
| `docs/js/cars.js` | the cars |
| `docs/js/game.js` | the module for browser games |
| `docs/js/params.js` | the expert parameters and the examples |
| `docs/js/panel.js` | the instruments, one cluster for each kind of machine |
| `docs/js/key.js` | the lock and its key |
| `docs/js/bars.js` | the two ends of a handlebar |
| `docs/js/text.js` | every word the page shows |
| `docs/js/car.js` | the car: tyres, gearbox, traction and launch control |

To add a parameter: one line in `core/params.h`, one in `docs/js/designer.js` for its automatic value, one in `docs/js/params.js` to show it.

## Credits

The idea of an engine you can hear comes from [Engine Simulator](https://github.com/ange-yaghi/engine-sim) by Ange Yaghi (AngeTheGreat). EAEngineSim is a separate project written from scratch and shares no code with it.

It uses the font Barlow Semi Condensed (SIL Open Font License).

The names of cars and makers belong to their owners. They are used only to say which engine it is; EAEngineSim has no link with any maker.

MIT licence, © 2026 Gabriele Vierti.
