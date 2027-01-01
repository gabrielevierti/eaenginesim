// EAEngineSim in Unity. Put this script on the object with the AudioSource, call Drive() from FixedUpdate and give WheelTorque()
// to your wheels. If your car already has an engine model, use SetThrottle and SetRpm instead and only take the sound.
// The native library goes in Assets/Plugins: libeaenginesim.dylib (Mac), eaenginesim.dll (Windows), libeaenginesim.so (Linux, Android),
// libeaenginesim.a (iOS). SDK.md says how to build each one.
//
//   void FixedUpdate() {
//     float w = 0; foreach (var c in driven) w += c.rpm / driven.Length * Mathf.PI / 30;                 // rad/s
//     var car = EAEngineSim.Input.Default;
//     car.throttle = pedal; car.gear = gear; car.gearRatio = ratios[gear] * finalDrive; car.wheelSpeed = w;
//     car.airSpeed = body.linearVelocity.magnitude;
//     engine.Drive(car);
//     float torque = engine.WheelTorque(w, wheelInertia, Time.fixedDeltaTime);
//     foreach (var c in driven) c.motorTorque = torque / driven.Length;
//   }
using System;
using System.Runtime.InteropServices;
using UnityEngine;

[RequireComponent(typeof(AudioSource))]
public class EAEngineSim : MonoBehaviour
{
#if UNITY_IOS && !UNITY_EDITOR
    const string LIB = "__Internal";
#else
    const string LIB = "eaenginesim";
#endif
    public enum Quality { High, Medium, Low }
    public enum Source { Exhaust, Intake, Mechanical, Boost }

    /// What the car is doing. eaenginesim.h explains every field.
    [StructLayout(LayoutKind.Sequential)]
    public struct Input
    {
        public float throttle, clutch; public int gear, assist;
        public float torqueCut, revLimit, gearRatio, wheelSpeed, efficiency, airSpeed, airTemperature, airPressure, torqueMax, clutchRpm;
        public static Input Default { get { Input i; eaes_input_init(out i); return i; } }
    }
    /// What the engine does to the car.
    [StructLayout(LayoutKind.Sequential)]
    public struct Output
    {
        public float rpm, wheelTorque, wheelInertia, clutchMax, clutchSpeed, engineAtWheels, engineInertia, engineTorque, powerKw, clutchLock, boostBar, manifoldBar, exhaustTempC;
        public float fuelGramsPerSecond, airGramsPerSecond, flame, shakeNm, firingHz, knock, redline, idle;
        public int running, limiter, shifting;
    }

    [DllImport(LIB)] static extern IntPtr eaes_create(float sampleRate, int quality);
    [DllImport(LIB)] static extern void eaes_destroy(IntPtr e);
    [DllImport(LIB)] static extern void eaes_set_quality(IntPtr e, int quality);
    [DllImport(LIB)] static extern int eaes_load_car(IntPtr e, [MarshalAs(UnmanagedType.LPStr)] string id);
    [DllImport(LIB)] static extern int eaes_load_text(IntPtr e, [MarshalAs(UnmanagedType.LPStr)] string text);
    [DllImport(LIB)] static extern void eaes_start(IntPtr e);
    [DllImport(LIB)] static extern void eaes_stop(IntPtr e);
    [DllImport(LIB)] static extern void eaes_ignition(IntPtr e, int on);
    [DllImport(LIB)] static extern void eaes_starter(IntPtr e, int held);
    [DllImport(LIB)] static extern void eaes_input_init(out Input i);
    [DllImport(LIB)] static extern void eaes_update(IntPtr e, ref Input i);
    [DllImport(LIB)] static extern void eaes_get_output(IntPtr e, out Output o);
    [DllImport(LIB)] static extern float eaes_step_wheels(ref Output o, float wheelSpeed, float otherTorque, float inertia, float dt);
    [DllImport(LIB)] static extern float eaes_wheel_torque(ref Output o, float wheelSpeed, float inertia, float dt);
    [DllImport(LIB)] static extern void eaes_set_throttle(IntPtr e, float v);
    [DllImport(LIB)] static extern void eaes_set_rpm(IntPtr e, float rpm);
    [DllImport(LIB)] static extern void eaes_set_load(IntPtr e, float torqueNm, float inertia);
    [DllImport(LIB)] static extern void eaes_set_mix(IntPtr e, int source, float gain);
    [DllImport(LIB)] static extern void eaes_render(IntPtr e, [In, Out] float[] data, int frames, int channels);
    [DllImport(LIB)] static extern float eaes_measure_torque(IntPtr e, float rpm);

    [Tooltip("A built-in car, for example ferrari-812-superfast")] public string carId = "porsche-911-gt3-rs";
    [Tooltip("Or a .eaengine file, from the web page or from eaes_save_text(), renamed to .txt")] public TextAsset engineFile;
    public Quality quality = Quality.Medium;
    public bool startOnAwake = true;
    [Tooltip("How loud the turbo or the supercharger is"), Range(0, 2)] public float boost = 1;

    /// The last answer of the engine: revs, torque, consumption, flames, rumble.
    public Output Answer => answer;
    Output answer; IntPtr engine = IntPtr.Zero; readonly object gate = new object();

    void Awake()
    {
        engine = eaes_create(AudioSettings.outputSampleRate, (int)quality);
        bool ok = engineFile != null ? eaes_load_text(engine, engineFile.text) == 1 : eaes_load_car(engine, carId) == 1;
        if (!ok) Debug.LogError("EAEngineSim: engine not found: " + (engineFile != null ? engineFile.name : carId));
        SetMix(Source.Boost, boost);
        // A constant clip keeps the source playing, so that OnAudioFilterRead is called and Unity can place the sound in 3D.
        var source = GetComponent<AudioSource>(); int rate = AudioSettings.outputSampleRate;
        var clip = AudioClip.Create("eaenginesim", rate, 1, rate, false); var ones = new float[rate]; for (int i = 0; i < rate; i++) ones[i] = 1; clip.SetData(ones, 0);
        source.clip = clip; source.loop = true; source.Play();
        if (startOnAwake) eaes_start(engine);
    }
    void Update() { if (engine != IntPtr.Zero) eaes_get_output(engine, out answer); }
    void OnDestroy() { lock (gate) { if (engine != IntPtr.Zero) eaes_destroy(engine); engine = IntPtr.Zero; } }

    public void StartEngine() { eaes_start(engine); }
    public void StopEngine() { eaes_stop(engine); }
    /// As the driver does it: key on, then the starter for as long as it is held.
    public void Ignition(bool on) { eaes_ignition(engine, on ? 1 : 0); }
    public void Starter(bool held) { eaes_starter(engine, held ? 1 : 0); }

    /// The complete loop: the car drives the engine, the engine drives the car. Call it at every FixedUpdate.
    public Output Drive(Input car) { eaes_update(engine, ref car); eaes_get_output(engine, out answer); return answer; }
    /// Torque for wheels that Unity moves (WheelCollider), all driven wheels together. inertia: of those wheels, kg m2 (half of mass times radius squared, each).
    public float WheelTorque(float wheelSpeed, float inertia, float dt) { return eaes_wheel_torque(ref answer, wheelSpeed, inertia, dt); }
    /// New speed of wheels that your own code moves. Steadier than WheelTorque.
    public float StepWheels(float wheelSpeed, float torqueOfTyresAndBrakes, float inertia, float dt) { return eaes_step_wheels(ref answer, wheelSpeed, torqueOfTyresAndBrakes, inertia, dt); }

    /// Sound only: your car has its own engine model and decides the speed. Call both every frame.
    public void SetThrottle(float v) { eaes_set_throttle(engine, v); }
    public void SetRpm(float rpm) { eaes_set_rpm(engine, rpm); }
    /// Or let the engine turn against a load: torque at the crank (Nm) and inertia (kg m2).
    public void SetLoad(float torqueNm, float inertia) { eaes_set_load(engine, torqueNm, inertia); }

    public void SetMix(Source source, float gain) { eaes_set_mix(engine, (int)source, gain); }
    public void SetQuality(Quality q) { eaes_set_quality(engine, (int)q); }
    /// Full-throttle torque at a given speed, to draw a torque curve. Takes some milliseconds.
    public float MeasureTorque(float rpm) { return eaes_measure_torque(engine, rpm); }

    float[] buffer = new float[0];
    void OnAudioFilterRead(float[] data, int channels)
    {
        lock (gate)
        {
            if (engine == IntPtr.Zero) return;
            if (buffer.Length != data.Length) buffer = new float[data.Length];
            eaes_render(engine, buffer, data.Length / channels, channels);
            for (int i = 0; i < data.Length; i++) data[i] *= buffer[i];      // data holds the 3D volume of the constant clip
        }
    }
}
