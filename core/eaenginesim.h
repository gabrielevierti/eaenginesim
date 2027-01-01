/* EAEngineSim: the engine of your car, for games. Performance, response and sound come from the same simulation.
 *
 * Add eaenginesim.cpp to your project, include this header, and call eaes_render() from your audio
 * callback. No other dependency, no recordings, no files to load, no allocation after eaes_create().
 *
 *   eaes_engine* e = eaes_create(48000, EAES_HIGH);
 *   eaes_load_car(e, "ferrari-812-superfast");          // or eaes_load_spec() with your own numbers
 *   eaes_start(e);
 *
 *   // every game frame: tell the engine what the car is doing, take back what the engine does to the car
 *   eaes_input in; eaes_input_init(&in);
 *   in.throttle = pedal;  in.gear = gear;  in.gear_ratio = gearbox * final_drive;
 *   in.wheel_speed = driven_wheels;  in.air_speed = speed;
 *   eaes_update(e, &in);
 *   eaes_output out; eaes_get_output(e, &out);
 *   driven_wheels = eaes_step_wheels(&out, driven_wheels, torque_of_tyres_and_brakes, wheel_inertia, dt);
 *
 *   // audio callback
 *   eaes_render(e, buffer, frames, 2);
 *
 * Threads: update, set, load and get functions may be called from the game thread while the audio thread
 * renders. Changes are picked up at the next call to eaes_render(), which is also what makes time pass.
 *
 * MIT licence. Copyright (c) 2026 Gabriele Vierti.
 */
#ifndef EAES_H
#define EAES_H
#ifdef __cplusplus
extern "C" {
#endif

#if defined(_WIN32) && defined(EAES_SHARED)
  #define EAES_API __declspec(dllexport)
#elif defined(__GNUC__) || defined(__clang__)
  #define EAES_API __attribute__((visibility("default")))
#else
  #define EAES_API
#endif

typedef struct eaes_engine eaes_engine;

/* How finely the gas is simulated. Medium costs about a quarter of high, low about a tenth. */
enum { EAES_HIGH = 0, EAES_MEDIUM = 1, EAES_LOW = 2 };

/* What you hear: the engine and nothing else. Tyres, wind and road are your game's. Use separate stems to place each source at its
 * own spot of the car. EAES_BOOST is the turbo or the supercharger, blow-off included; silent on engines without one. */
enum { EAES_EXHAUST = 0, EAES_INTAKE = 1, EAES_MECHANICAL = 2, EAES_BOOST = 3, EAES_SOURCES = 4 };

typedef struct eaes_state {
  float rpm, torque_nm, power_kw;     /* torque and power at the crank, averaged over one engine cycle */
  float boost_bar, manifold_bar;      /* boost above the atmosphere, absolute manifold pressure */
  float exhaust_temp_c;               /* for glowing manifolds */
  float flame;                        /* 0..1, jumps up when unburnt fuel goes off in the exhaust */
  float redline, idle;                /* of the engine that is loaded */
  int running, limiter;               /* 1 while it runs; 1 while the rev limiter cuts */
} eaes_state;

EAES_API eaes_engine* eaes_create(float sample_rate, int quality);
EAES_API void eaes_destroy(eaes_engine*);
EAES_API void eaes_set_quality(eaes_engine*, int quality);     /* change it with distance */

/* --- which engine --- */
EAES_API int eaes_car_count(void);
EAES_API const char* eaes_car_id(int index);                     /* "porsche-911-gt3-rs" */
EAES_API const char* eaes_car_name(int index);                   /* "Porsche 911 GT3 RS" */
EAES_API int eaes_load_car(eaes_engine*, const char* id);     /* 1 if found */
EAES_API int eaes_load_text(eaes_engine*, const char* text);  /* a .eaengine file exported from the web page */

/* --- an engine from its data sheet --- */
enum { EAES_PETROL = 0, EAES_E85 = 1, EAES_DIESEL = 2, EAES_METHANOL = 3 };
enum { EAES_NATURAL = 0, EAES_TURBO = 1, EAES_SUPERCHARGED = 2 };
enum { EAES_QUIET = 0, EAES_SPORT = 1, EAES_OPEN = 2 };
enum { EAES_FRONT = 0, EAES_MID = 1, EAES_REAR = 2 };
typedef struct eaes_spec {
  const char* layout;                 /* "i4", "i6", "v6", "b6" (flat six), "v8" (cross-plane), "v8f" (flat-plane), "v10", "v12"...: eaes_layout_id() lists them */
  int cylinders; float bank_angle;    /* instead of layout: how many, and the V in degrees (0 in line, 180 flat)... */
  float firing[16];                   /* ...and the crank angle, 0..720, at which each one fires */
  /* everything below may stay 0: it will be chosen for you */
  float displacement_cc, bore_mm, stroke_mm, compression, redline_rpm, idle_rpm;
  float power_kw, power_rpm, torque_nm, torque_rpm, torque_rpm_to;      /* what the maker declares; the last one is the end of a flat torque curve */
  float boost_bar;                    /* a first guess, corrected until torque is right */
  int aspiration, fuel, exhaust, place, valves;                         /* the lists above; valves per cylinder: 2 or 4 */
  float character;                    /* 0 calm .. 1 racing, -1 worked out from the power */
  int individual_throttles;           /* 0, 1, or -1 worked out */
} eaes_spec;
EAES_API void eaes_spec_init(eaes_spec*);
/* Designs the engine, then adjusts what makers do not publish until it gives the declared power and torque.
 * That takes from half a second to some seconds: do it on a loading thread, or once, keeping eaes_save_text().
 * Returns the error left (0.01 is 1 %), 0 when no power or torque was given, -1 if the spec makes no sense. */
EAES_API float eaes_load_spec(eaes_engine*, const eaes_spec*);
/* Writes the loaded engine as text for eaes_load_text(). Returns the length; call it with size 0 to know how much room it needs. */
EAES_API int eaes_save_text(eaes_engine*, char* text, int size);
EAES_API int eaes_layout_count(void);
EAES_API const char* eaes_layout_id(int index);

/* --- driving it --- */
EAES_API void eaes_start(eaes_engine*);                       /* starter motor, then idle */
/* or as the driver does it: key on (the fuel pump primes), starter for as long as it is held, key off. Let go too soon and it does not start */
EAES_API void eaes_ignition(eaes_engine*, int on);
EAES_API void eaes_starter(eaes_engine*, int held);
EAES_API void eaes_start_running(eaes_engine*, float rpm);    /* already running */
EAES_API void eaes_stop(eaes_engine*);
EAES_API void eaes_set_throttle(eaes_engine*, float zero_to_one);

/* The complete way: the car drives the engine and the engine drives the car. Call both every frame. */
typedef struct eaes_input {
  /* driver */
  float throttle;                     /* 0..1 */
  float clutch;                       /* pedal: 0 released, 1 pressed */
  int gear;                           /* -1 reverse, 0 neutral, 1, 2... */
  int assist;                         /* 1: the clutch slips off the line and never stalls, ignition is cut going up, the throttle blips going down */
  float torque_cut;                   /* 0..1, share of the explosions to skip: for traction and launch control. Quicker than the throttle, and heard */
  float rev_limit;                    /* rpm, 0 = the engine's own. A lower one holds the engine there: launch control, pit lane limiter */
  /* drivetrain */
  float gear_ratio;                   /* turns of the engine for one turn of the wheels: gearbox x final drive */
  float wheel_speed;                  /* driven wheels, rad/s (their mean, as the differential does). Wheelspin and lock-up are heard and felt */
  float efficiency;                   /* of the drivetrain, 0.92 to begin with */
  /* air */
  float air_speed;                    /* m/s through the air: head wind added, slipstream taken away. Pushes air into the intake */
  float air_temperature;              /* degrees Celsius */
  float air_pressure;                 /* bar: 1.013 at the sea, 0.80 at 2000 m */
  /* traction control inside the engine, quicker than any game loop */
  float torque_max;                   /* Nm at the crank that the tyres can take right now, 0 = no limit */
  float clutch_rpm;                   /* with torque_max: revs at which the clutch slips off the line, 0 = it finds its own */
} eaes_input;
typedef struct eaes_output {
  float rpm;
  float wheel_torque;                 /* Nm on the driven wheels all together, engine braking included. To move the wheels use the two functions below */
  float wheel_inertia;                /* kg m2 of engine and flywheel as the wheels feel them. 0 when the clutch slips */
  float clutch_max, clutch_speed, engine_at_wheels, engine_inertia;      /* the same exchange in detail, used by eaes_step_wheels() */
  float engine_torque, power_kw;      /* at the crank */
  float clutch_lock;                  /* 1 locked, 0 slipping or open */
  float boost_bar, manifold_bar, exhaust_temp_c;
  float fuel_g_s, air_g_s;            /* consumption */
  float flame;                        /* 0..1, jumps up when unburnt fuel goes off in the exhaust */
  float shake_nm, firing_hz;          /* strength and frequency of the pulses: controller rumble, camera, steering wheel */
  float knock;                        /* above 0 when the engine is detonating */
  float redline, idle;
  int running, limiter, shifting;
} eaes_output;
EAES_API void eaes_input_init(eaes_input*);
EAES_API void eaes_update(eaes_engine*, const eaes_input*);
EAES_API void eaes_get_output(const eaes_engine*, eaes_output*);
/* Moves the driven wheels forward by dt with the engine attached, and returns their new speed (rad/s). Use it when your game
 * works out the speed of the wheels by itself: it stays steady at any frame rate, also while the clutch slips or bites.
 * other_torque: what tyres and brakes do to the wheels, Nm. inertia: of the wheels, kg m2. It may be called many times per frame. */
EAES_API float eaes_step_wheels(eaes_output*, float wheel_speed, float other_torque, float inertia, float dt);
/* For wheels moved by a physics engine that only takes a torque: the torque to apply for the next dt. It never pushes the
 * wheels past the speed at which the clutch closes. Once per frame. */
EAES_API float eaes_wheel_torque(const eaes_output*, float wheel_speed, float inertia, float dt);

/* Sound only: your drivetrain already has its own engine model and decides the speed. Call this every frame. */
EAES_API void eaes_set_rpm(eaes_engine*, float rpm);
/* Or the engine turns by itself against your load: torque at the crank in Nm, inertia seen by the crank in kg m2. */
EAES_API void eaes_set_load(eaes_engine*, float torque_nm, float inertia);

/* --- sound --- */
/* Interleaved samples, 1 or 2 channels, roughly -1..1 whatever the engine. Overwrites out. With out NULL time passes in silence. */
EAES_API void eaes_render(eaes_engine*, float* out, int frames, int channels);
/* The sources apart, mono: stems[EAES_EXHAUST]... Any of the pointers may be NULL. */
EAES_API void eaes_render_stems(eaes_engine*, float* const stems[EAES_SOURCES], int frames);
EAES_API void eaes_set_mix(eaes_engine*, int source, float gain);      /* 1, 0.7, 0.45, 1 to begin with */

EAES_API void eaes_get_state(const eaes_engine*, eaes_state* out);

/* --- every number, by name: "boost", "redline", "cr"... (core/params.h lists them) --- */
EAES_API int eaes_set_param(eaes_engine*, const char* name, float value);     /* 1 if it exists */
EAES_API int eaes_set_exhaust(eaes_engine*, int position);                      /* 0 as made, 1 valves open, 2 modified: equal pipes, X, small silencer. Louder and fuller, not rougher */
EAES_API float eaes_get_param(const eaes_engine*, const char* name);

/* Measures torque (Nm) at full throttle, faster than real time. Use it to fill your drivetrain's torque curve. */
EAES_API float eaes_measure_torque(eaes_engine*, float rpm);

#ifdef __cplusplus
}
#endif
#endif
