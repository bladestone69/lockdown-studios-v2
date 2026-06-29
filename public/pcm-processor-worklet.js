// AudioWorklet processor for capturing microphone audio as 16-bit PCM at 24 kHz.
// The browser loads this file, registers the processor, and creates an AudioWorkletNode.
// Captured chunks are sent to the main thread via postMessage for base64 encoding + WebSocket transport.

class PCMProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (input && input.length > 0) {
      // Convert Float32 (range -1..1) to Int16 (-32768..32767)
      const int16 = new Int16Array(input.length);
      for (let i = 0; i < input.length; i++) {
        const s = Math.max(-1, Math.min(1, input[i]));
        int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      // Transfer the underlying ArrayBuffer to avoid a copy
      this.port.postMessage(int16, [int16.buffer]);
    }
    return true;
  }
}

registerProcessor("pcm-processor", PCMProcessor);
