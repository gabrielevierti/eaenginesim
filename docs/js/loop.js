// The two halves of the loop between a car and its engine, shared by game.js and by the page.
const clamp = (x, a, b) => Math.min(b, Math.max(a, +x || 0));

// What the car is doing -> what the simulation needs. Speeds in m/s, wheelSpeed in rad/s, gearRatio = gearbox x final drive,
// airSpeed = speed through the air, torqueCut = share of the explosions to skip (traction control),
// revLimit = a lower rev limit (launch control, pit lane), 0 for the engine's own, torqueMax = Nm at the crank that the tyres can take (0 no limit), clutchRpm = where the clutch slips off the line. Everything has a default.
export function toEngine({ throttle = 0, clutch = 0, gear = 1, assist = true, torqueCut = 0, revLimit = 0, gearRatio = 0, efficiency = 0.92, wheelSpeed = 0, airSpeed = 0, airTemperature = 20, airPressure = 1.013, torqueMax = 0, clutchRpm = 0 } = {}) {
  const ratio = gear ? Math.abs(gearRatio) * (gear < 0 ? -1 : 1) : 0, air = clamp(Math.abs(airSpeed), 0, 200);
  return { ratio, efficiency: clamp(efficiency, 0.3, 1), set: { mode: 4, throttle: clamp(throttle, 0, 1), clutchPed: clamp(clutch, 0, 1), assist: assist ? 1 : 0, torqueCut: clamp(torqueCut, 0, 1), revLimit: clamp(revLimit, 0, 30000), torqueMax: clamp(torqueMax, 0, 1e5), slipRpm: clamp(clutchRpm, 0, 30000), gearNo: gear, driveW: clamp(wheelSpeed * ratio, -3000, 3000), ram: 0.3 * air * air, ambT: clamp(airTemperature + 273.15, 200, 345), ambP: clamp(airPressure, 0.35, 1.3) } };
}

// What the simulation measured -> what the engine does to the car. T(name) reads a measurement.
export function fromEngine(T, { ratio, efficiency }, inertia, cylinders, o = {}) {
  const run = T('running') > 0.5, lock = T('lock');
  o.running = run; o.rpm = T('rpm'); o.torque = run ? T('torque') : 0; o.power = run ? T('power') : 0; o.boost = T('boost'); o.manifold = T('map'); o.exhaustTemp = T('egt') - 273; o.fuel = run ? T('fuelFlow') : 0; o.air = run ? T('air') : 0;
  o.flame = T('pop'); o.shake = T('shake'); o.firing = o.rpm * cylinders / 120; o.knock = T('knock'); o.limiter = T('cut') > 0.5; o.shifting = T('shifting') > 0.5;
  // locked, the wheels get the engine's own torque and carry its inertia; slipping, they get what the clutch lets through
  const crank = lock * o.torque + (1 - lock) * T('clutchTq'); o.clutchLock = ratio ? lock : 0; o.wheelTorque = crank * ratio * (crank > 0 ? efficiency : 2 - efficiency); o.wheelInertia = lock * inertia * ratio * ratio;
  o.clutchMax = T('clutchMax') * Math.abs(ratio); o.clutchSpeed = ratio ? o.rpm * 0.1047198 / ratio : 0; o.engineAtWheels = o.torque * ratio * (o.torque > 0 ? efficiency : 2 - efficiency); o.engineInertia = inertia * ratio * ratio; return o;
}

// Moves the driven wheels forward by dt with the engine attached and returns their new speed (rad/s). It stays steady at any
// frame rate, also while the clutch slips or bites. other: what tyres and brakes do to the wheels, Nm. I: their inertia.
export function stepWheels(o, w, other, I, dt) {
  const J = o.engineInertia || 0, E = o.engineAtWheels || 0, most = o.clutchMax || 0; if (J <= 0 || most <= 0) return w + other * dt / I;
  if (o.clutchLock > 0.5) return (o.clutchSpeed = w + (other + E) * dt / (I + J));
  // slipping: suppose the clutch closes within this step. If it is not strong enough it pushes as hard as it can
  const s = o.clutchSpeed, both = (I * w + J * s + (other + E) * dt) / (I + J); let need = (both - w) * I / dt - other;
  if (Math.abs(need) <= most) return (o.clutchSpeed = both); need = Math.sign(need) * most; o.clutchSpeed = s + (E - need) * dt / J; return w + (other + need) * dt / I;
}
