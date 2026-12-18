# Updating a Tavus PAL via API: ElevenLabs v4 and Georgian

Date: 2026-11-28 · PAL: `p320d4e57430` ("Georgian Crisis First Aid")

## Summary

Two settings on the live PAL were changed through the Tavus API, with no dashboard editing.

| Setting | Field | Before | After |
| --- | --- | --- | --- |
| ElevenLabs model | `layers.tts.tts_model_name` | `eleven_turbo_v2_5` | `eleven_v4_turbo` |
| PAL language | `languages` | `[]` (empty, so English by default) | `["ka"]` (Georgian) |

The voice ID, engine (`elevenlabs`) and system prompt were not touched. With no language set, PAL Maker says the PAL speaks English, which is the likely reason the avatar drifted into English.

## How the API works

A PAL is edited with `PATCH https://tavusapi.com/v2/pals/{pal_id}`. It is an ordinary HTTP call, not an AI step: Tavus's server saves the exact values it receives.

- **Auth:** header `x-api-key: <your Tavus API key>`. Read it from `.env.local`; never paste it into code or documents.
- **Body:** a JSON array of [JSON Patch (RFC 6902)](https://datatracker.ietf.org/doc/html/rfc6902) operations, each with `op`, `path` and `value`.
- **Paths** follow the PAL's own shape, so read the PAL first (Step 1).
- **Responses:** `200` with the updated PAL; `304` if nothing changed; `409` with `maker_changes` if the PAL has unpublished edits in PAL Maker (`?force=true` discards those edits, so avoid it); `422` for a malformed patch.
- **Scope:** new conversations use the updated PAL. The dashboard reads the same stored PAL.

Reference: [Tavus Update PAL](https://docs.tavus.io/api-reference/pals/patch-pal).

## Step 1: Read the PAL

A `GET` shows the exact field names and current values. The commands load `TAVUS_API_KEY` and `TAVUS_PAL_ID` from `.env.local` (Git Bash).

```bash
set -a && . ./.env.local && set +a
curl -s -H "x-api-key: $TAVUS_API_KEY" \
  "https://tavusapi.com/v2/pals/$TAVUS_PAL_ID"
```

Before the changes: `layers.tts.tts_engine` = `elevenlabs`, `layers.tts.tts_model_name` = `eleven_turbo_v2_5`, `languages` = `[]`.

The response includes `layers.tts.api_key`, so mask it before showing or sharing any output.

## Step 2: Change the ElevenLabs model to v4

The PAL Maker model dropdown does not list `eleven_v4_turbo`, so the value was set through the API with one `replace` operation:

```bash
curl -X PATCH "https://tavusapi.com/v2/pals/$TAVUS_PAL_ID" \
  -H "x-api-key: $TAVUS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '[{"op":"replace","path":"/layers/tts/tts_model_name","value":"eleven_v4_turbo"}]'
```

Tavus returned `200` and accepted the value. Tavus does not document a list of valid model names, so acceptance alone does not prove the name exists at ElevenLabs. A later test call did produce speech.

## Step 3: Set the PAL language to Georgian

PAL Maker's Languages panel said "No languages set. This PAL speaks English, unless a conversation names another language when it starts." The API field is `languages`, an array of codes. Georgian is `ka` (ISO 639-1), and Tavus only honors it as the single entry: in a longer list it is skipped.

```bash
curl -X PATCH "https://tavusapi.com/v2/pals/$TAVUS_PAL_ID" \
  -H "x-api-key: $TAVUS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '[{"op":"replace","path":"/languages","value":["ka"]}]'
```

Tavus returned `200`. A language set on a conversation overrides the PAL's list rather than merging with it. The app does not set one, so the PAL's value applies.

## Step 4: Verify

```bash
curl -s -H "x-api-key: $TAVUS_API_KEY" "https://tavusapi.com/v2/pals/$TAVUS_PAL_ID" | python -c "
import sys,json
d=json.load(sys.stdin);t=d['layers']['tts']
print(d['languages'], t['tts_engine'], t['tts_model_name'], t['external_voice_id'], d['updated_at'])"
```

Observed after the changes:

| Field | Value |
| --- | --- |
| `languages` | `["ka"]` |
| `tts_engine` | `elevenlabs` |
| `tts_model_name` | `eleven_v4_turbo` |
| `external_voice_id` | unchanged |

A short test call then spoke Georgian only before the app's 20-second timer ended it.

## Caveats and revert

- **Do not re-save the voice section in PAL Maker.** Its model dropdown has no v4 option, so saving there may reset the model.
- **Keep `languages` to the single entry `["ka"]`.** Adding other languages makes Tavus skip Georgian.
- **Keys are secrets.** The ElevenLabs key shown in PAL Maker was exposed in a screenshot and should be rotated in ElevenLabs, then updated in the PAL's TTS settings.
- **Model name is unverified.** Confirm `eleven_v4_turbo` against ElevenLabs' model list.

Revert the model:

```bash
curl -X PATCH "https://tavusapi.com/v2/pals/$TAVUS_PAL_ID" \
  -H "x-api-key: $TAVUS_API_KEY" -H "Content-Type: application/json" \
  -d '[{"op":"replace","path":"/layers/tts/tts_model_name","value":"eleven_turbo_v2_5"}]'
```

To clear the language, replace `/languages` with `[]`.
