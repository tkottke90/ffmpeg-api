# Node JS API Boilerplate

Tech: Node JS, Typescript, Express, Decorators


## POST /api/v1/concat

Stitches ordered audio segments into one file (stateless; the result is returned in the response).

Multipart form fields:

| Field | Default | Notes |
| --- | --- | --- |
| `audio` | required | Repeat once per segment; order sent = order joined |
| `gapSeconds` | `0.7` | Silence between segments (0–30, `0` = none) |
| `outputFormat` | `mp3` | `mp3`, `wav`, `flac`, `ogg`, `m4a` |
| `normalize` | `true` | `loudnorm` on each segment (consistent level between segments), then once over the joined output |

Output is always 24 kHz mono. Errors: `400` for missing/invalid input, `422` if ffmpeg cannot decode a segment.

```sh
curl -F audio=@intro.wav -F audio=@news.wav -F gapSeconds=0.7 localhost:5000/api/v1/concat -o show.mp3
```
