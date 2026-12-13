# MediaFlow Stage 1A: Windows setup

Use PowerShell (normal, not Administrator). Everything here is free.

## A. Run the app
1. `node -v` and `npm -v`. Next.js 14.2 needs Node 18.17 or newer. If yours is older, STOP and tell me. Do not upgrade on your own.
2. Extract the zip to e.g. `C:\dev\mediaflow`, then: `cd C:\dev\mediaflow`
3. `copy .env.example .env.local` (adjust paths if needed; use forward slashes)
4. `npm install`
5. `npm run doctor`  (checks Node, FFmpeg, data folder)
6. PowerShell window 1: `npm run dev`
7. PowerShell window 2: `npm run worker`
8. Open http://localhost:3000

## B. Build whisper.cpp (needed from Stage 4; safe to do now)
Needs three free tools: Git for Windows, CMake (tick "Add to PATH"), and Visual Studio 2022 Build Tools with the "Desktop development with C++" workload (a large download). Atlas OS strips some Windows components; if the VS installer fails, tell me and we will use a portable MinGW compiler instead.

```
git clone https://github.com/ggml-org/whisper.cpp C:\tools\whisper.cpp
cd C:\tools\whisper.cpp
cmake -B build -DGGML_AVX=ON -DGGML_AVX2=OFF -DGGML_FMA=OFF -DGGML_F16C=ON -DGGML_BMI2=OFF
cmake --build build -j 4 --config Release
.\models\download-ggml-model.cmd tiny
.\build\bin\Release\whisper-cli.exe -m models\ggml-tiny.bin -f samples\jfk.wav
```
The last command should print a transcript of a short speech clip. The flags turn off AVX2/FMA, which your i5-3570 lacks. If cmake warns that a flag is unknown, or the program crashes immediately, send me the exact message.
If the model download script fails, download `ggml-tiny.bin` from the `ggerganov/whisper.cpp` page on Hugging Face into `C:\tools\whisper.cpp\models`.

Benchmark: `npm run doctor -- "C:\path\to\any\video.mp4"` prints your real transcription speed.

## C. Test checklist
1. Upload a short MP4 (under 1 minute). The upload bar moves; the file info appears with true resolution and duration.
2. Resolution list shows only heights BELOW the source. Pick one and convert.
3. With the worker stopped, the job shows "Queued... Is the worker running?" Start the worker; progress moves.
4. Download the MP4 and play it. Check its resolution (File Properties > Details).
5. Upload a .txt renamed to .mp4: expect a clear error.
6. Upload a file over MAX_UPLOAD_MB: expect a clear error.
7. Wait FILE_TTL_MINUTES (set it to 2 to test): files vanish from `data\uploads` and `data\outputs`.
