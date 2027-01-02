// A small car to put around the engine: weight that moves, tyres that can slide, drag and downforce, a gearbox that thinks
// a traction control and a launch control. The page uses it on the road; copy it to start your own browser game, or use the car you have.
//
//   const car = new Car({ mass: 1450, drive: 'rwd', ratios: [15.4, 10, 7.2, 5.5, 4.4, 3.5], redline: 9000 });
//   // every frame
//   car.step(dt, engine.output, { throttle, brake, wind, surface });
//   engine.update(car.input(throttle));
//
// Launch control: standing still, brake and full gas together. The engine waits at the right speed, the brake goes, the car goes.
import { stepWheels } from './loop.js';

// What the electronics of a bike can do, from 0, off, to 3, the most. lift: keeps the front wheel down. slide: traction control. engine: how much of the engine braking is taken away.
// map: 1 everything, 2 softer, 3 rain. hole: 'front', 'both' or '' - what of the suspension can be latched down before a start; low: the back can be lowered again on the move
export const BIKE_AIDS = { lift: 2, slide: 2, engine: 1, map: 1, pit: false, hole: '', low: false }, PIT = 60;
const MAPS = [[1, 1], [1, 1], [0.86, 1.25], [0.62, 1.5]];

export const GRIP = { asphalt: 1.1, concrete: 1.05, wet: 0.72, gravel: 0.58, grass: 0.42, snow: 0.22 }, ROLL = { asphalt: 0.012, concrete: 0.013, wet: 0.014, gravel: 0.03, grass: 0.06, snow: 0.035 };
const g = 9.81, RPM = 9.5493, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), mix = (a, b, t) => a + (b - a) * t;

export class Car {
  constructor(o = {}) {
    // cla: downforce area in m2; front: share of the weight on the front wheels; tall: height of the weight / wheelbase; grip: of the tyres, 1 = a good road tyre
    Object.assign(this, { mass: 1400, cda: 0.62, cla: 0.4, wheelR: 0.32, wheelJ: 2.6, bike: false, drive: 'rwd', front: 0.52, tall: 0.2, grip: 1, ratios: [14, 9, 6.6, 5.1, 4.1, 3.4], idle: 800, redline: 7000, powerAt: 0, torque: 0, diesel: false, automatic: true, traction: true, launch: true, launchAt: 0, lift: 2, slide: 2, engine: 1, map: 1, pit: false, hole: '', low: false, forced: false, neutral: false, box: 'dct', shiftTime: 0.15, downTime: 0 }, o); this.tq = this.from = 0;
    this.speed = this.wheel = this.slip = this.push = 0; this.load = 1; this.gear = 0; this.wait = 0; this.distance = 0; this.air = {}; this.pull = 0; this.mood = 0; this.held = 0; this.high = 0; this.cap = 1; this.cut = this.ease = this.soft = this.slow = 0; this.room = 1; this.share = 0.6; this.hold = 0; this.most = 0; this.trust = 1;
    this.flow = 0; this.foot = 0; this.wave = 0; this.start = 0; this.clutch = 0; this.limit = 0; this.bite = 1; this.timer = null; this.closed = 0; this.still = this.pressed = false; this.want = 0; this.asked = 0; this.hand = 0; this.nose = this.rise = this.thump = 0; this.fork = this.tail = 0.3; this.latched = this.squat = false;      // start: 1 waiting on the launch control, 2 leaving; timer: seconds and metres since the last standing start
  }
  // The paddles, in automatic too: the gearbox does as told and goes back to choosing by itself a few seconds after the last touch.
  // They always answer. A lower gear that would over-rev the engine waits until the car is slow enough. Neutral comes before first: down()
  // reaches it only when the car is almost still, so that changing down never leaves you without an engine; to(0) takes it at any speed.
  up() { if (this.neutral) this.#engage(); else this.#ask(1); }
  down() { if (!this.neutral && (this.want || this.gear) <= 1 && this.speed < 2.5) this.to(0); else if (!this.neutral) this.#ask(-1); }
  to(k) { if (!k) { this.neutral = true; this.gear = this.want = this.hand = 0; this.start = this.clutch = this.limit = 0; } else { if (this.neutral) this.#engage(); if (!this.cvt) this.#ask(k - (this.want || this.gear)); } }
  #engage() { this.neutral = false; this.want = 0; this.wait = 0.25; this.gear = 1; if (!this.cvt) while (this.gear < this.ratios.length && this.speed / this.wheelR * this.ratios[this.gear - 1] * RPM > this.redline * 0.7) this.gear++; }
  #ask(d) { if (this.cvt || !d) return; if (this.start) this.start = this.clutch = this.limit = 0; this.want = clamp((this.want || this.gear) + d, 1, this.ratios.length); this.asked = 1.6; this.hand = 6; }
  // MotoGP, 2018 to 2026: before a start the fork and the back are pressed down and latched there. A lower weight lifts the front wheel later, and more of the engine reaches the road.
  // The front one lets go at the first hard braking and cannot be used again until the next start. The back one can be lowered again out of every corner, if the bike has it.
  ride() { if (!this.bike || !(this.hole || this.low)) return false; if (this.speed < 1) { const on = !(this.latched || this.squat); this.latched = on && !!this.hole; this.squat = on && (this.hole === 'both' || this.low); } else if (this.low) this.squat = !this.squat; else return false; return true; }
  // The bike as a body: how high the front wheel is, and where the two suspensions stand
  #body(dt, lift, brake) {
    const W = this.mass * g, n = 6, h = dt / n; this.thump = 0;
    for (let i = 0; i < n; i++) { const a = 7.3 * (Math.max(this.push, 0) / Math.max(lift * 1.064, 1) - (1 - 0.82 * this.nose)) - 2.2 * this.rise; this.rise += a * h; this.nose += this.rise * h; if (this.nose <= 0) { if (this.rise < -0.9) this.thump = Math.min(1, -this.rise / 3); this.nose = 0; this.rise = Math.max(0, this.rise); } }
    if (this.nose > 1.1) { this.nose = 1.1; this.rise = Math.min(0, this.rise); } if (brake > 0.25 && this.speed > 5) this.latched = this.squat = false;
    const G = this.pull / g, f = this.latched ? 0.92 : this.nose > 0.02 ? 0.04 : clamp(0.3 - 0.26 * G, 0.04, 0.95), r = this.squat ? 0.95 : clamp(0.3 + 0.24 * G, 0.02, 0.8), k = Math.min(1, dt * 9); this.fork += (f - this.fork) * k; this.tail += (r - this.tail) * k;
  }
  // out: what the engine gives. Tyres are stiff, so the step is cut in small pieces.
  step(dt, out, { throttle = 0, brake = 0, wind = 0, surface = 'asphalt', airTemperature = 20, airPressure = 1.013 } = {}) {
    if (!(dt > 0)) return;
    const W = this.mass * g, rho = airPressure * 1e5 / (287 * (airTemperature + 273.15)), v = this.speed + wind, q = 0.5 * rho * v * Math.abs(v), mu = GRIP[surface] * this.grip * (this.bike ? 1.15 : 1), n = Math.max(16, Math.ceil(dt * 2400)), h = dt / n, v0 = this.speed;
    this.air = { airSpeed: v, surface, airTemperature, airPressure }; this.load = 1 + q * this.cla / W;                                    // downforce presses the tyres down...
    const tall = this.bike ? this.tall * (1 - (this.latched ? 0.06 : 0) - (this.squat ? 0.1 : 0)) : this.tall, front = clamp(this.front - tall * this.pull / g, this.bike ? 0.02 : 0.1, this.bike ? 0.98 : 0.9); this.share = this.drive === 'awd' ? 1 : this.drive === 'fwd' ? front : 1 - front;      // pulling away, the weight moves to the back
    // a bike that pulls harder than this lifts its front wheel. What happens then is a matter of wheelie control, or of the right hand of who rides it: see #grip
    // Burnout: traction control off, standing still, brake and gas together. The front brakes hold the car, the driven wheels are left free to spin
    this.burn = !this.traction && this.drive === 'rwd' && !this.bike && this.gear === 1 && brake > 0.5 && throttle > (this.burn ? 0.2 : 0.7) && this.speed < 3; if (this.burn && this.start) this.start = this.clutch = this.limit = 0;
    const lift = this.bike ? 0.94 * W * this.load * this.front / tall : Infinity, hold = mu * W * this.load * (this.nose > 0.01 ? 1 : this.share), roll = ROLL[surface] * W * this.load, free = (this.burn ? 1.6 : brake) * mu * W * this.load * (1 - this.share), R = this.wheelR, bt = (this.burn ? 0 : brake) * mu * W * this.share * R * 0.92, safe = 0.7 + 0.1 * this.speed;
    for (let i = 0; i < n; i++) {
      this.slip = this.wheel * R - this.speed; this.push = hold * Math.sin(1.45 * Math.atan(1.6 * this.slip / (Math.abs(this.speed) * (this.bike ? 0.055 : 0.08) + 0.6))); const w0 = this.wheel;
      this.wheel = stepWheels(out, this.wheel, -this.push * R - bt * Math.sign(this.wheel) * (this.slip < -safe ? clamp(2 + this.slip / safe, 0.05, 1) : 1), this.wheelJ, h); if (brake > 0 && w0 > 0 && this.wheel < 0) this.wheel = 0;
      const moving = this.speed > 0.05 ? 1 : 0; this.speed += (this.push - q * this.cda * moving - (roll + free) * moving) / this.mass * h; if (this.speed < 0) this.speed = 0;      // ...and drag eats the power
    }
    if (this.start === 1) this.speed = this.wheel = this.slip = this.push = 0;                                   // held by its own brakes
    this.pull += ((this.speed - v0) / dt - this.pull) * Math.min(1, dt * 7); this.distance += this.speed * dt; this.wait = Math.max(0, this.wait - dt);
    this.still = brake > 0.1 && this.speed < 0.6 && !this.burn;                                                              // foot on the brake and not moving: the clutch is down, or the engine would stall against the brakes
    if (this.bike) this.#body(dt, lift, brake); this.hold = this.bike ? hold : Math.min(hold, lift); this.up0 = lift; this.mu = mu; if (this.neutral) this.gear = 0; else if (!this.gear) this.gear = 1; this.#grip(dt, out); this.#drag(dt); if (this.neutral) this.cap = 1; else if (!this.#converter(dt, out, throttle, brake) && !this.#launch(dt, out, throttle, brake) && !this.#paddles(dt, throttle, brake) && out.running) this.#shift(dt, out, throttle, brake); this.#watch(dt, throttle);
  }
  // Traction control. It knows how much torque the road can take right now and looks for the throttle that gives just that, by comparing it with what the
  // engine is really giving: so the push stays steady, there is nothing to correct and nothing to hear. Skipping explosions is quicker but it is felt,
  // so it is kept for when the tyres have already run away: ice, a kerb, a violent change of gear.
  #grip(dt, out) {
    const best = 0.55 + 0.085 * this.speed, over = (this.slip - best) / best, i = this.gear > 0 ? (this.cvt ? this.pulley || this.ratios[0] : this.ratios[this.gear - 1]) : 0; this.most = Math.max(this.most * (1 - dt * 0.01), out.torque || 0, this.torque * 0.8);
    this.tq = this.bike && i && this.start !== 1 ? this.tq : 0; if (this.bike && i && this.start !== 1 && !this.volts) return this.#electronics(dt, out, over, i); if (!this.traction || !i || this.start === 1) { this.cap = this.room = 1; this.cut = this.soft = 0; return; }
    const road = (this.hold * this.wheelR + clamp(this.pull, 0, 20) / this.wheelR * (this.wheelJ + (out.engineInertia || 0))) / (0.92 * i), share = road / Math.max(this.most, 1), shut = out.clutchLock > 0.5, rpm = Math.max(out.rpm || 0, 1);
    if (this.volts) {                                 // an electric motor gives exactly what it is asked for: work the pedal out, there is nothing to look for
      const give = Math.min(this.volts.nm, this.volts.kw * 1000 / Math.max(rpm / RPM, 1)), want = road * (0.97 - 0.12 * clamp(over, -0.5, 2)); this.even = mix(this.even || want, want, Math.min(1, dt * 14));
      this.cap = this.room = clamp(Math.pow(this.even / give, 0.8), 0.05, 1); this.cut = 0; this.soft = 0; return;
    }
    const guess = Math.sqrt(share * clamp(rpm / this.redline, 0.12, 1)) * 1.25;                                                  // a first idea, good for any engine; trust corrects it for this one
    this.road = road; this.pullTq = mix(this.pullTq || 0, out.torque || 0, Math.min(1, dt * 12));
    if (this.met === 1) { this.met = 2; this.trust = clamp(Math.max(this.gas, this.keep * 0.8) * clamp(Math.pow(road / Math.max(this.pullTq, road * 0.1), 0.6), 0.5, 2.2) / guess, 0.3, 3); }      // the launch is over: go on from the gas there is
    if ((shut || this.flow) && !out.shifting && (this.wait < 0.12 || this.start || this.flow) && this.pressed && this.room < 1.02) {
      const want = road * (0.98 - 0.3 * (this.start ? 0 : clamp(over, -0.6, 1.5))), have = Math.max(out.torque || 0, want * 0.3); this.trust = clamp(this.trust * Math.exp(clamp(Math.log(want / have), -0.5, 0.35) * dt * (have > want ? 7 : 4)), 0.3, 3);
    }
    this.cap = share > 1.35 ? 1 : clamp(guess * this.trust, 0.12, 1);
    this.room += clamp(this.cap - this.room, -dt * 5, dt * (shut ? 1.8 : 0.9)); if (this.start) this.room = Math.min(this.room, this.cap);
    // changing up, the flywheel comes down all at once on tyres that are already at their limit: the clutch lets it through a little at a time
    this.slow = shut || out.shifting ? 0 : this.slow + dt; this.soft = !shut && !this.start && !this.flow && this.gear > 1 && share < 1.1 && this.pressed ? clamp((1.15 - this.hold * this.wheelR * (0.9 + (this.bike ? 4 : 2.4) * this.slow) / Math.max(this.most * (this.forced ? 3.2 : 2) * i * 0.92, 1)) / 1.2, 0, 0.85) : Math.max(0, this.soft - dt * 6);
    const want = shut || !this.start ? clamp((over - 0.7) * 0.5, 0, 0.75) : 0; this.cut += (want - this.cut) * Math.min(1, dt * (want > this.cut ? 40 : 14));
  }
  // A bike leaves the job to its engine: here only how much torque it may give. The engine does the rest within a few turns of the crank.
  // Three things can ask for less: the tyre (traction control), the front wheel (wheelie control), and the map the rider has chosen. Without wheelie control it is the rider who shuts the gas when the front gets too high.
  #electronics(dt, out, over, i) {
    const m = (this.wheelJ + (out.engineInertia || 0)) * clamp(this.pull, 0, 20) / this.wheelR, to = F => (F * this.wheelR + m) / (0.92 * i), best = Math.max(this.most, 1); let want = best * 3;
    const S = this.traction ? this.slide || 2 : 0, L = this.lift; this.working = '';
    if (S) { const more = clamp(over - [0, 0.9, 0.35, 0][S], 0, 1.5), t = to(this.hold) * [0, 1.02, 0.95, 0.86][S] * (1 - 0.5 * more); if (t < want) { want = t; this.working = 'slide'; } } else want = Math.min(want, to(this.hold) * 1.7);
    const top = [0.2, 0.12, 0.045, 0.01][L], room = (this.nose + 0.22 * this.rise - top) / [0.26, 0.16, 0.12, 0.1][L], t = to(this.up0) * ([1.2, 1.06, 0.99, 0.92][L] - clamp(room, 0, 1.1)); if (t < want) { want = t; this.working = L ? 'lift' : 'hand'; }
    if (this.map > 1) want = Math.min(want, best * MAPS[this.map][0]); if (want > best * 0.98) this.working = '';
    this.tq = this.tq > 0 ? mix(this.tq, Math.max(want, best * 0.04), Math.min(1, dt * (want < this.tq ? 30 : 12))) : want; this.cap = this.room = this.gas = 1; this.soft = 0; this.cut += ((S ? clamp((over - 1.6) * 0.5, 0, 0.6) : 0) - this.cut) * Math.min(1, dt * 20);
  }
  // Engine braking control, on bikes. Braking hard leaves almost no weight on the back wheel, and the engine alone would drag it to a skid: a little gas keeps it turning with the road.
  #drag(dt) { const most = 0.25 + 0.025 * this.speed, over = clamp((-this.slip - most) / most, -1, 2); this.ease = this.bike && this.traction && this.gear > 0 && !this.start && this.speed > 5 ? clamp(this.ease + over * dt * (over > 0 ? 6 : 2.5), 0, 0.5) : 0; }
  // At what speed to leave. It is not the same for any two cars: a lot of torque on two wheels wants few revs, a peaky engine or four driven
  // wheels want many. x is how much of the engine's torque the road can take in first gear.
  launchRpm() {
    if (this.launchAt) return this.launchAt; const x = clamp((this.hold || this.mass * g * 0.55) * this.wheelR / (0.92 * this.ratios[0] * Math.max(this.torque || this.most, 1)), 0.2, 1.4), red = this.redline;
    const some = red * (this.diesel ? 0.3 + 0.18 * x : 0.24 + 0.42 * x), pull = (this.torqueAt || red * 0.6) * (this.forced ? 1.15 : 0.92); return clamp(mix(some, Math.max(some, pull), clamp((x - 0.4) / 0.35, 0, 1)) * (this.box === 'manual' ? 0.88 : 1), this.idle * 1.8, red * 0.8);
  }
  // off the line on a bike: a gentle hand slips the clutch low, a heavy one high, and after a launch where the engine was held
  slipAt(throttle) { if (this.speed > 14) this.from = 0; return Math.max(this.from, this.idle * 1.7 + (Math.min(this.launchRpm() * 0.85, this.redline * 0.55) - this.idle * 1.7) * Math.pow(clamp(throttle, 0, 1), 1.3)); }
  stallRpm() { return this.launchAt || this.redline * (this.diesel ? 0.44 : this.forced ? 0.38 : 0.42) * 0.8; }                      // the same for a torque converter held on the brakes
  // The standing start. Waiting: clutch open and engine held at that speed, by the control unit if the car has one (two clutches, robots), by the
  // driver's foot if it has a lever. Leaving: the clutch lets through what the road can take, until engine and wheels turn together.
  #launch(dt, out, throttle, brake) {
    // No traction control, first gear, standing still, foot to the floor: nobody feeds the clutch in gently. The revs go up, then it is dropped, and the tyres decide
    if (this.speed > 4 || throttle < 0.3) this.spent = false;
    if (!this.traction && !this.bike && !this.start && !this.burn && !this.cvt && this.box !== 'auto' && this.box !== 'ev' && this.gear === 1 && out.running && brake < 0.1) {
      if (!this.drop && !this.spent && throttle > 0.8 && this.speed < 1) this.drop = true;
      if (this.drop) { if (out.rpm > this.redline * 0.62 || throttle < 0.5) { this.drop = false; this.spent = true; this.clutch = 0; } else this.clutch = 1; return true; }
    } else this.drop = false;
    const hand = this.box === 'manual', at = this.start ? this.at : 0;
    if (!this.start) {
      if (this.burn || !this.launch || this.cvt || this.box === 'auto' || this.box === 'ev' || this.gear < 1 || !out.running || this.speed > 0.6 || brake < 0.5 || throttle < 0.75) return false;
      this.start = 1; this.bite = hand ? 1 : 0.82; this.closed = 0; this.at = this.launchRpm(); this.foot = this.hands = 0.2; this.rpm = this.rush = 0; this.clutch = 1; return true;
    }
    this.gear = 1; this.wait = this.start === 2 && this.met ? 0.08 : 0.4; this.mood = 1; this.limit = hand ? 0 : at;
    if (this.start === 1) {
      this.clutch = 1; if (throttle < 0.4) { this.start = 0; this.clutch = this.limit = 0; return false; }
      if (hand) { this.wave += dt; const to = at * (1 + 0.035 * Math.sin(this.wave * 6.3) + 0.02 * Math.sin(this.wave * 15.1)), e = (to - out.rpm) / at; this.#foot(dt, out.rpm, at, e, 0.8); }
      if (brake < 0.15) { if (this.bike) { this.start = 0; this.clutch = this.limit = 0; this.from = at; this.#zero(); return false; } this.start = 2; this.keep = 0.5; this.met = 0; this.rush = 0; this.#zero(); } else return true;
    }
    // The engine waits at its speed while the wheels come up to it. Once they have met, nothing must hold it back: the clutch closes and the gas stays where it was
    const turn = this.wheel * this.ratios[0] * RPM, rush = (out.rpm - (this.rpm || out.rpm)) / dt / at; this.rush = mix(this.rush, rush, 0.3); if (!hand) this.limit = Math.max(at * 1.12, turn * 1.2);
    if (!this.met && turn > at * 0.88 && turn > out.rpm * 0.95) this.met = 1; if (this.met) this.limit = 0; if (this.met !== 2) { const e = (at - out.rpm) / at; this.keep = clamp(this.keep * Math.exp(clamp(Math.log((this.road || 1) / Math.max(this.pullTq || 0, 1)), -0.5, 0.5) * dt * 4), 0.15, 0.9); this.gas = clamp(this.keep + 1.6 * e - 0.12 * this.rush, 0.06, 1); } else this.gas = this.gas + clamp(this.cap - this.gas, -dt * 5, dt * 2.5); this.room = this.gas;
    // the clutch of the engine closes by itself: here only how hard
    this.closed = out.clutchLock > 0.5 ? this.closed + dt : 0; if (throttle < 0.2 || brake > 0.3 || this.closed > 0.12 || this.speed > 25) { this.start = 0; this.clutch = this.limit = 0; return false; }
    if (!this.traction) { this.clutch = 0; return true; }
    if (this.met) { this.rpm = out.rpm; this.clutch = Math.max(0, this.clutch - dt * 5); return true; }
    const best = (0.55 + 0.09 * this.speed) * (hand ? 1.4 : 1), full = Math.max(this.most, 1) * (this.forced ? 3.2 : 2) * this.ratios[0] * 0.92, was = 1.15 - 1.2 * this.clutch; if (was > 0.12 && out.clutchMax > 1) this.strong = mix(this.strong || full, out.clutchMax * 0.92 / was, Math.min(1, dt * 30));
    this.bite = clamp(this.bite + clamp((best - this.slip) / best, -1.5, 0.8) * dt * 2.4, 0.35, 1.6);
    this.clutch = clamp((1.15 - this.hold * this.wheelR * this.bite / (this.strong || full)) / 1.2, 0, 0.92);
    // a small engine cannot give all that the road can take: if the revs fall, the clutch waits for them
    const low = this.idle * 1.3, soon = out.rpm + Math.min(0, out.rpm - (this.rpm || out.rpm)) / dt * 0.05; this.rpm = out.rpm; this.clutch = Math.max(this.clutch, 0.92 * (1 - clamp((soon - low) / Math.max(at * 0.85 - low, 1), 0, 1))); return true;
  }
  // An automatic with a torque converter has no clutch to dose: oil carries the torque, more of it the faster the engine spins. So it creeps up to
  // two thousand and something and stays there while the car catches up. With the brake held and full gas it pushes against its own brakes.
  #converter(dt, out, throttle, brake) {
    if (this.box !== 'auto' || this.gear !== 1 || !out.running) { if (this.flow) { this.flow = 0; this.clutch = this.start = 0; } return false; }
    const turn = this.wheel * this.ratios[0] * RPM, near = turn / Math.max(out.rpm, 1); if (!this.flow) { if (turn > this.idle * 1.3) return false; this.flow = 1; this.closed = 0; }
    this.closed = out.clutchLock > 0.5 ? this.closed + dt : 0; if (near > 0.93 && (this.closed > 0.1 || near > 0.98) && this.speed > 1) { this.flow = 0; this.clutch = this.start = 0; return false; }
    const most = Math.max(this.torque || this.most, 1), stall = this.redline * (this.diesel ? 0.44 : this.forced ? 0.38 : 0.42), n = Math.max(out.rpm || 0, 0), n0 = this.idle * 1.25, i = this.ratios[0] * 0.92;
    let carry = 0.92 * most * Math.max(0, n * n - n0 * n0) / (stall * stall - n0 * n0) * (near > 0.75 ? 1 + (near - 0.75) * 5 : 1);
    if (this.launch && !this.burn && this.speed < 0.6 && brake > 0.5 && throttle > 0.75) { if (!this.start) { this.start = 1; this.at = this.stallRpm(); this.foot = 0.4; this.rpm = this.rush = 0; } } else if (this.start === 1) { if (brake < 0.15 && throttle > 0.5) { this.start = 2; this.trust = 1; this.#zero(); } else if (brake < 0.4 || throttle < 0.4) this.start = 0; }
    if (this.start === 1) { carry = Math.min(carry, 0.5 * brake * this.mu * this.mass * g * this.share * this.wheelR / i); this.#foot(dt, n, this.at, (this.at - n) / this.at, 1); }
    if (this.traction && this.start !== 1) carry = Math.min(carry, 0.93 * this.hold * this.wheelR / i);
    const was = 1.15 - 1.2 * this.clutch; if (was > 0.1 && out.clutchMax > 1) this.strong = mix(this.strong || most * (this.forced ? 3.4 : 2.2) * i, out.clutchMax * 0.92 / was, Math.min(1, dt * 30)); this.clutch = clamp((1.15 - carry * i / (this.strong || most * (this.forced ? 3.4 : 2.2) * i)) / 1.2, 0, 1); this.mood = Math.max(this.mood, throttle); this.wait = Math.max(this.wait, 0.25); return true;
  }
  // a foot that holds a speed: it feels how far the engine is, and how fast it is getting there
  #foot(dt, rpm, at, e, most) { const rate = (rpm - (this.rpm || rpm)) / dt / at; this.rpm = rpm; this.rush = mix(this.rush || 0, rate, 0.35); this.foot = clamp(this.foot + clamp(e, -0.3, 0.3) * dt * 1.6, 0, most); this.hands = clamp(this.foot + e * 1.6 - this.rush * 0.16, 0, 1); }
  #zero() { this.timer = { on: true, t: 0, d: 0, t100: 0, t200: 0, d400: 0 }; }
  // the stopwatch: it starts with the car, by launch control or not
  #watch(dt, throttle) {
    const rose = throttle > 0.3 && !this.pressed; this.pressed = throttle > (this.pressed ? 0.05 : 0.3); if (rose && this.speed < 2.5 && this.gear > 0 && !this.start) this.#zero();      // creeping counts as standing
    const T = this.timer; if (this.speed < 0.15) { if (this.start !== 2 && throttle > 0.05 && this.gear > 0 && this.start !== 1) this.#zero(); else if (T && T.on && this.start !== 2 && T.t > 0.5) T.on = false; if (this.start !== 2) return; }
    if (!T || !T.on) return; T.t += dt; T.d += this.speed * dt; if (!T.t100 && this.speed >= 100 / 3.6) T.t100 = T.t; if (!T.t200 && this.speed >= 200 / 3.6) T.t200 = T.t; if (!T.d400 && T.d >= 402.3) T.d400 = T.t; if (T.t > 90) T.on = false;
  }
  // true while the driver is choosing. By hand or not, the engine is never left to stall or to push at walking pace in a high gear.
  #paddles(dt, throttle, brake) {
    if (this.cvt) return false; const road = i => this.speed / this.wheelR * this.ratios[i - 1] * RPM, free = this.wait <= 0;
    if (this.want === this.gear) this.want = 0; if (this.want) { if (brake < 0.1 || this.want > this.gear) this.asked -= dt; if (this.asked < 0) this.want = 0; }
    if (this.want && free) { const next = this.gear + Math.sign(this.want - this.gear); this.gear0 = this.gear; if (next > this.gear || Math.max(road(next), this.bike ? this.wheel * this.ratios[next - 1] * RPM : 0) < this.redline * (this.bike ? 0.88 : 1.01)) { this.gear = next; this.asked = 1.6; this.wait = (next < this.gear0 ? this.downTime || this.shiftTime : this.shiftTime) + 0.06; } }
    if (this.automatic && this.hand > 0) { if (brake < 0.1) this.hand -= dt; if (this.gear < this.ratios.length && throttle > 0.3 && road(this.gear) > this.redline * 0.985 && !this.want) { this.want = this.gear + 1; this.asked = 1.6; } }
    const hands = !this.automatic || this.hand > 0; if (!hands) return false;
    if (!this.want && free && this.gear > 1 && road(this.gear) < this.idle * 1.25) { this.gear--; this.wait = this.shiftTime + 0.15; }
    if (this.speed < 0.5 && throttle < 0.02) { this.hand = 0; if (this.gear > 1 && !this.want) this.gear = 1; }
    return true;
  }
  // The automatic gearbox. A gentle foot changes early, a heavy one near the red line, and everything in between in between.
  #shift(dt, out, throttle, brake) {
    const n = this.ratios.length, red = this.redline, at = i => this.wheel * this.ratios[i - 1] * RPM, road = i => this.speed / this.wheelR * this.ratios[i - 1] * RPM;
    if (this.cvt) return;
    if (this.speed < 0.5 && throttle < 0.02) { this.gear = 1; return; }
    this.mood = Math.max(throttle, this.mood - dt * (brake > 0.1 ? 0.04 : 0.16));                                                         // it remembers how you were driving for a few seconds
    this.held = throttle < 0.04 ? this.held + dt : 0; if (this.wait > 0) return;
    // where to change up and down for this foot; on snow and gravel it changes early, like a winter programme
    const slick = this.traction && this.mu < 0.62;
    const foot = Math.pow(clamp((Math.max(throttle, this.mood * 0.75) - 0.12) / 0.76, 0, 1), 1.15) * (slick ? 0.45 : 1), best = Math.min(red * 0.975, this.powerAt ? Math.max(this.powerAt * 1.05, red * 0.88) : red);
    const calm = Math.max(this.idle * 2.1, red * (this.diesel ? 0.42 : 0.36)), up = mix(calm, best, foot), down = Math.max(this.idle * 1.35, mix(red * (this.diesel ? 0.27 : 0.2), up * 0.52, foot));
    const now = at(this.gear);
    this.high = now > up ? this.high + dt : 0;
    if (throttle > 0.04) {
      // up: only while pulling, and only if the next gear does not fall into a hole
      if (this.gear < n && !this.burn && now > up && out.clutchLock > 0.5 && (at(this.gear + 1) > down * 1.08 || this.high > 0.5) && (this.slip < 1.5 + 0.12 * this.speed || this.high > (this.traction ? 0.35 : 1.6))) { this.gear++; this.wait = this.shiftTime + mix(0.55, 0.22, foot); this.high = 0; return; }
      // foot down: straight to the lowest gear that still has room to rev
      if (this.gear > 1 && road(this.gear) < down) { let k = this.gear - 1; if (throttle > 0.8 && !slick) while (k > 1 && road(k - 1) < best * 0.86) k--; if (road(k) < best * 0.93) { this.gear = k; this.wait = (this.downTime || this.shiftTime) + 0.3; } }
      else if (throttle > 0.8 && !slick && this.gear > 1 && road(this.gear - 1) < best * 0.72) { let k = this.gear - 1; while (k > 1 && road(k - 1) < best * 0.8) k--; this.gear = k; this.wait = this.shiftTime + 0.35; }
    } else if (this.gear > 1 && (brake > 0.1 ? road(this.gear - 1) < mix(red * 0.42, best * 0.86, clamp(this.mood * 0.7 + brake * 0.45 - 0.15, 0, 1)) : road(this.gear) < Math.max(this.idle * 1.5, red * 0.19))) { this.gear--; this.wait = (this.downTime || this.shiftTime) + (brake > 0.1 ? 0.16 : 0.4); }      // slowing down: one gear at a time, with a blip
    else if (this.held > 2.5 && this.gear < n && brake < 0.05 && road(this.gear) > calm * 1.35) { this.gear++; this.wait = this.shiftTime + 0.85; }              // rolling with the foot off for a while: it relaxes
  }
  // what to tell the engine
  input(throttle, extra = {}) {
    let ratio = this.gear > 0 ? this.ratios[this.gear - 1] : this.gear < 0 ? this.ratios[0] : 0;
    if (this.cvt && this.gear > 0) {                               // no steps: the engine chooses its speed, the pulleys follow
      const want = mix(this.idle * 1.5, this.redline * 0.92, Math.pow(clamp(throttle, 0, 1), 0.8)) / RPM / Math.max(this.wheel, 1); this.pulley = clamp((this.pulley || this.ratios[0]) + (clamp(want, this.ratios[this.ratios.length - 1] * 0.75, this.ratios[0]) - (this.pulley || this.ratios[0])) * 0.045, 1.5, 40); ratio = this.pulley;
    }
    // the map changes the answer of the grip, the engine brake map leaves the plates a little open when the grip is shut, and in the pit lane the engine is held at 60 km/h in whatever gear
    let limit = this.limit, ease = this.ease; if (this.bike) { if (this.map > 1) throttle = Math.pow(throttle, MAPS[this.map][1]); if (this.engine > 1 && this.gear > 0 && !this.start && this.speed > 6) ease = Math.max(ease, (this.engine - 1) * 0.022); if (this.pit && this.gear > 0 && !this.start) limit = Math.max(this.idle * 1.3, PIT / 3.6 / this.wheelR * ratio * RPM); }
    return { throttle: this.start === 1 && this.limit === 0 ? this.hands || 0 : Math.max(ease, Math.min(throttle, this.start === 1 || !this.traction || this.bike && !this.start ? 1 : this.start ? (this.flow ? this.cap : this.gas ?? 0.7) : this.room)), assist: !this.start && !this.flow, torqueCut: this.cut, torqueMax: this.tq, clutchRpm: this.tq > 0 && this.gear === 1 ? this.slipAt(throttle) : 0, clutch: this.still && !this.start && !this.flow ? 1 : Math.max(this.clutch, this.soft), revLimit: limit, gear: this.gear, gearRatio: ratio, wheelSpeed: this.wheel, roadSpeed: this.speed, slipSpeed: this.slip, tyreLoad: this.load, ...this.air, ...extra };
  }
}
export const ratiosOf = p => ['g1', 'g2', 'g3', 'g4', 'g5', 'g6', 'g7', 'g8'].slice(0, p.gears || 6).map(k => p[k] * p.finalG);
// what a Car needs to know, from the numbers of an engine file and the simple choices of the page
export const carFrom = (p, s = {}, more = {}) => ({
  ...(p.evKw > 0 ? { volts: { nm: p.evNm, kw: p.evKw } } : {}), mass: p.mass + 75, cda: p.cda, wheelR: p.wheelR, ratios: ratiosOf(p), idle: p.idle, redline: p.redline, diesel: p.fuel === 2, drive: s.drive || (s.style < 0.3 && !s.place ? 'fwd' : 'rwd'), cvt: !!s.cvt,
  ...(s.bike ? { bike: true, tall: 0.42, wheelJ: 0.75, launchAt: Math.round(p.redline * 0.0055) * 100 } : {}), front: s.bike ? 0.51 : s.front ? s.front : s.place === 'rear' ? 0.39 : s.place === 'mid' ? 0.42 : s.drive === 'fwd' || (!s.drive && s.style < 0.3) ? 0.62 : 0.53, grip: s.grip || 1, forced: p.forced > 0 && !(p.evKw > 0), box: s.ev ? 'ev' : s.cvt ? 'cvt' : s.box && (p.shiftKind === 1) === (s.box === 'auto') && (p.shiftKind === 2) === (s.box === 'manual') ? s.box : ['dct', 'auto', 'manual'][p.shiftKind] || 'dct', shiftTime: (p.shiftMs || 150) / 1000, downTime: (p.shiftDn || 0) / 1000, ...more,
});
