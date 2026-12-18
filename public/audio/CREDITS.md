# Dealer voice

The Spanish and English tracks contain original dialogue synthesized offline with the [Kokoro model](https://huggingface.co/hexgrad/Kokoro-82M) using [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx). The voice blends use em_santa and em_alex for Spanish and am_santa and am_puck for English. Pitch, pace and radio coloration were adjusted by line.

The six chuckles are excerpts from [male evil giggle male collection by MeanRaccoon](https://freesound.org/people/MeanRaccoon/sounds/829359/), released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). They were trimmed, retimed, filtered and mixed with the dialogue. The recording is used directly as an effect.

Each entry in src/features/blackjack/lib/voiceCues.ts pairs its subtitle with an offset and a length in 24 kHz samples. Keep those indices and both dealer MP3s together when updating the dialogue.
