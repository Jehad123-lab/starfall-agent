/* Starfall mic AudioWorklet processor.
   Same-origin file on purpose: the CSP is script-src 'self', and
   Chrome Android blocks blob: worklet modules under it. Accumulates
   mic frames on the audio thread and posts 4096-sample chunks to the
   main thread for PCM encoding. */
class StarfallMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(4096);
    this.filled = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      let offset = 0;
      while (offset < channel.length) {
        const take = Math.min(channel.length - offset, 4096 - this.filled);
        this.buffer.set(channel.subarray(offset, offset + take), this.filled);
        this.filled += take;
        offset += take;
        if (this.filled === 4096) {
          const chunk = this.buffer;
          this.buffer = new Float32Array(4096);
          this.filled = 0;
          this.port.postMessage(chunk, [chunk.buffer]);
        }
      }
    }
    return true;
  }
}
registerProcessor("starfall-mic", StarfallMic);
