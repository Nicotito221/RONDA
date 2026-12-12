/**
 * Mezcla de voz + beat en el navegador del MC (Web Audio).
 *
 *   micrófono ─► voz(gain) ─┬─► destino publicado (una sola pista para rival y público)
 *                           └─► analizador (vúmetro)
 *   beat(sintético) ─► beat(gain) ─┬─► destino publicado
 *                                  └─► monitor(gain) ─► parlantes/auriculares del MC
 *
 * El MC escucha el beat localmente (sin latencia de red) pero NO su propia voz,
 * para evitar retorno. Rival y público reciben UNA mezcla: no hay beat duplicado.
 * El beat se genera con osciladores y ruido: no usa grabaciones de terceros.
 */
export interface AudioMix {
  ctx: AudioContext;
  outputTrack: MediaStreamTrack;
  micStream: MediaStream;
  setVoiceEnabled(on: boolean): void;
  setBeatEnabled(on: boolean): void;
  setBeatVolume(v: number): void; // 0..1
  setMonitorVolume(v: number): void; // 0..1
  voiceLevel(): number; // 0..1
  close(): Promise<void>;
}

export async function createAudioMix(micDeviceId?: string): Promise<AudioMix> {
  const micStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      deviceId: micDeviceId ? { exact: micDeviceId } : undefined,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
      channelCount: 1,
    },
    video: false,
  });
  const ctx = new AudioContext({ latencyHint: "interactive" });
  if (ctx.state === "suspended") await ctx.resume();

  const dest = ctx.createMediaStreamDestination();
  const mic = ctx.createMediaStreamSource(micStream);
  const voice = ctx.createGain();
  voice.gain.value = 1;
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  mic.connect(voice);
  voice.connect(dest);
  voice.connect(analyser);

  const beatBus = ctx.createGain();
  beatBus.gain.value = 0.5;
  const beatOn = ctx.createGain();
  beatOn.gain.value = 0;
  const monitor = ctx.createGain();
  monitor.gain.value = 0.8;
  beatBus.connect(beatOn);
  beatOn.connect(dest);
  beatOn.connect(monitor);
  monitor.connect(ctx.destination);

  const beat = startBeat(ctx, beatBus, 90);
  const buf = new Uint8Array(analyser.fftSize);
  const outputTrack = dest.stream.getAudioTracks()[0]!;

  return {
    ctx,
    outputTrack,
    micStream,
    setVoiceEnabled: (on) => voice.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.01),
    setBeatEnabled: (on) => beatOn.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.02),
    setBeatVolume: (v) => beatBus.gain.setTargetAtTime(clamp(v), ctx.currentTime, 0.02),
    setMonitorVolume: (v) => monitor.gain.setTargetAtTime(clamp(v), ctx.currentTime, 0.02),
    voiceLevel: () => {
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const s of buf) peak = Math.max(peak, Math.abs(s - 128) / 128);
      return peak;
    },
    async close() {
      beat.stop();
      micStream.getTracks().forEach((t) => t.stop()); // libera el micrófono
      outputTrack.stop();
      await ctx.close();
    },
  };
}

const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Beat boom-bap sintético con planificación anticipada (no depende de timers precisos). */
function startBeat(ctx: AudioContext, out: AudioNode, bpm: number): { stop(): void } {
  const step = 60 / bpm / 4; // semicorcheas
  // 16 pasos: bombo (k), redoblante (s), hi-hat (h)
  const kick = [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0];
  const snare = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
  const hat = [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1];
  const noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

  let next = ctx.currentTime + 0.1;
  let i = 0;
  const schedule = () => {
    while (next < ctx.currentTime + 0.2) {
      const s = i % 16;
      if (kick[s]) playKick(ctx, out, next);
      if (snare[s]) playNoise(ctx, out, noise, next, "bandpass", 1800, 0.18, 0.7);
      if (hat[s]) playNoise(ctx, out, noise, next, "highpass", 7000, 0.04, 0.25);
      next += step;
      i++;
    }
  };
  const timer = setInterval(schedule, 25);
  schedule();
  return { stop: () => clearInterval(timer) };
}

function playKick(ctx: AudioContext, out: AudioNode, t: number) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.setValueAtTime(140, t);
  osc.frequency.exponentialRampToValueAtTime(42, t + 0.12);
  g.gain.setValueAtTime(1, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
  osc.connect(g).connect(out);
  osc.start(t);
  osc.stop(t + 0.4);
}

function playNoise(ctx: AudioContext, out: AudioNode, buffer: AudioBuffer, t: number, type: BiquadFilterType, freq: number, dur: number, vol: number) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t);
  src.stop(t + dur + 0.02);
}
