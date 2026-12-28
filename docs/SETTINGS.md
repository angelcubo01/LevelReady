# LevelReady settings and data

[Back to the README](../README.md)

## OpenAI and budget

Create a key in your [OpenAI project](https://platform.openai.com/api-keys) with billing and the required model access. In **Settings**, enter the key and click **Save key**. The first AI request checks provider access. You can replace or remove the saved key at any time.

The local server stores the saved key under Windows user protection (DPAPI). On other platforms it uses an owner-only file. The server never returns the saved key to the UI. Alternatively, copy `.env.example` to `.env.local`, set `OPENAI_API_KEY` and restart. A saved key takes precedence. Removing it restores any environment key.

The [API and ChatGPT Plus are billed separately](https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus). The default monthly budget is €5. The local ledger estimates costs from usage, model rates and `B2_USD_PER_EUR`. For models with no local tariff, it uses the reservation estimate. The OpenAI billing dashboard shows actual charges.

The seven roles cover exam generation, validation and Writing, live conversation, recorded speech, transcription, Speaking assessment and photo generation. See [model defaults](../lib/models.ts) for the initial choices. The Speaking Part 3 diagram is drawn locally and costs nothing to render.

### Choosing models

Go to **Settings → AI models** and click **Refresh models** after saving a key. The server calls [GET /v1/models](https://developers.openai.com/api/reference/resources/models/methods/list) using the saved key. It checks public model specifications separately, without sending the key to the documentation site. Only models compatible with each task are offered. Click **Save models** to apply your choices to new API requests. This does not regenerate saved exams.

The local reference list works before refresh. The refreshed list is specific to the current API key. Refresh again to discover new public models and price changes. Unknown or private models without matching public specifications are omitted. Each card shows the rate date and links to the model specification. If the documentation is temporarily unavailable the server can reuse a previously verified specification. If the provider changes its documentation format, new models or rates may not appear until the parser is updated. Check [OpenAI pricing](https://developers.openai.com/api/docs/pricing/) before relying on estimates. Rates are USD per million tokens or per minute as shown. Only the generation estimate is included in the generation dialogue.

Model choices saved in the UI override environment defaults. Set `OPENAI_SYNTHESIS_MODEL` to configure the default for recordings separately from live voice. Recorded voices support the Realtime and speech endpoints. For speech responses without token usage, costs are estimated from audio duration and script length.

## Local storage

The server keeps your exams, attempts, recordings, saved key and settings under `data/`. Stop the server before backing up the whole folder so the SQLite database and media stay together. The key on Windows is tied to your user account. You may need to enter it again on a new computer.

Use [the environment template](../.env.example) to override defaults. `B2_DATA_DIR` changes the storage directory. Keep it outside `public/` and version control. The theme preference is stored in the browser.

## Scoring

Marking uses [Cambridge practice references](https://www.cambridgeenglish.org/exams-and-tests/qualifications/first/preparation/). Scale scores are estimates interpolated between published practice marks. Above the highest reference point, estimates between 180 and 190 are marked with an asterisk. Below the minimum the app shows `<122`. An overall estimate requires five usable scores.

Demo Reading and Listening use real answer keys. Demo Writing and Speaking show illustrative marks and feedback by default. Audio stays local unless you choose **Mark with AI** on submission or in a saved sample report. This choice applies to the current attempt, including any parts retained in a retake. AI marking sends the task and relevant answers or recordings to OpenAI. Transcription and feedback use your API budget. Delete your Speaking recordings and transcript from the report.

The included demo photos were generated with ImageGen as a two-by-two sheet showing bicycle repair, gardening, library study and an outdoor drawing class. The included demo recordings use [Kokoro](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) with five English voices.

## Optional local voices

Run `npm --prefix tools/voices ci` and `node tools/voices/worker.mjs` from the project root. Reload Settings and choose Kokoro under Listening and recorded voices. On a fresh start LevelReady prefers Kokoro if installed. Saved model choices and explicit environment overrides take priority. The voice worker loads on demand and exits after 90 seconds of inactivity. Failed local synthesis never switches to a paid voice automatically.

The selected voice model applies to new recordings. Existing exam files remain unchanged. LevelReady caches fixed examiner questions and generates them ahead of time when local voices are selected. CPU speed affects the delay before each new partner reply. Live calls always use the selected OpenAI Realtime model.

To rebuild the bundled demo after editing scripts, install local voices and run `npm run demo:audio`. For the optional tempo and silence adjustment, install FFmpeg on the path or set `FFMPEG_PATH` to its executable, then run `npx tsx scripts/pace-demo.ts` once. The script updates cue offsets and durations.
