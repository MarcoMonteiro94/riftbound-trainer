"""Generate the original background loop committed in public/audio/theme.ogg.

Original synthesis (sine pads and soft bells), no samples and no third-party
material. Output is released under CC0 1.0; see docs/audio-credits.md.
"""
import math
import wave
from typing import Tuple

RATE = 22050
DURATION = 25.0
CHORD_LEN = 5.0
CHORDS = [
    (146.83, 174.61, 220.00),  # D minor
    (116.54, 146.83, 174.61),  # Bb major
    (174.61, 220.00, 261.63),  # F major
    (130.81, 164.81, 196.00),  # C major
    (146.83, 174.61, 220.00),  # D minor, resolves back into the loop
]
BELLS = [587.33, 440.00, 698.46, 523.25, 587.33]


def envelope(t: float, start: float, end: float, fade: float = 0.9) -> float:
    if t < start or t > end:
        return 0.0
    x = min(t - start, end - t)
    return min(1.0, x / fade) if x < fade else 1.0


def chord_at(t: float) -> Tuple[float, float, float]:
    index = min(len(CHORDS) - 1, int(t / CHORD_LEN))
    start = index * CHORD_LEN
    t0, t1, t2 = CHORDS[index]
    if index > 0 and t - start < 0.9:
        prev = CHORDS[index - 1]
        k = (t - start) / 0.9
        return tuple(prev[i] * (1 - k) + (t0, t1, t2)[i] * k for i in range(3))  # type: ignore[return-value]
    return t0, t1, t2


def sample(t: float) -> float:
    f1, f2, f3 = chord_at(t)
    # Soft low-pass-ish pad: fundamental plus quiet overtones, slow breathing.
    pad = 0.0
    for i, freq in enumerate((f1, f2, f3)):
        phase = t * freq * 2 * math.pi
        breath = 0.82 + 0.18 * math.sin(2 * math.pi * (0.07 + i * 0.013) * t + i)
        pad += breath * (
            0.55 * math.sin(phase) + 0.16 * math.sin(2 * phase) + 0.06 * math.sin(3 * phase)
        )
    pad *= 0.16
    # Gentle bell pluck every 2.5 seconds.
    bell = 0.0
    slot = int(t / 2.5)
    local = t - slot * 2.5
    if local < 2.2:
        freq = BELLS[slot % len(BELLS)]
        decay = math.exp(-local * 2.4)
        bell = 0.11 * decay * (math.sin(2 * math.pi * freq * local) + 0.3 * math.sin(2 * math.pi * freq * 2 * local))
    # Fade the edges so the loop has no click.
    edge = min(1.0, t / 0.4, (DURATION - t) / 0.4)
    return (pad + bell) * max(0.0, edge)


def main() -> None:
    frames = int(RATE * DURATION)
    with wave.open("/tmp/riftbound-theme.wav", "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(RATE)
        data = bytearray()
        for i in range(frames):
            value = max(-1.0, min(1.0, sample(i / RATE)))
            data.extend(int(value * 32767).to_bytes(2, "little", signed=True))
        out.writeframes(bytes(data))


if __name__ == "__main__":
    main()
