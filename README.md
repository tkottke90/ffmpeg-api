# Fffmpeg Service

A simple REST API which interacts with the `ffmpeg` CLI.

---
## Inspiration

I was working on a project to transcribe spoken audio files into text that I could then enter into my notebook.  To achieve this I needed to (1) extract audio files from video files and (2) convert those audio files to WAV.  This allows me to use the _Whisper API_ which accepts WAV files

---
## Developer Setup

TBD

---
## Release Process

Releases are cut with the `release` skill (`.agents/skills/release/SKILL.md`, symlinked into `.claude/skills/`). Ask your agent to "release a patch/minor/major" and it will build the UI and API, bump the version, draft a changelog, and — after you confirm — push the tag and create the GitHub Release.

Pushing a `v*` tag triggers `.github/workflows/release.yaml`, which builds the frontend into `backend/public`, builds the Docker image, pushes it to the Zot registry, and attaches it to the GitHub Release as a `.tar`. Tags like `v1.2.3-dry-run-<timestamp>` run the build only.

All mechanical steps live in `bin/release.sh` (see the header for phases).

---
## Service Deployment

This service is designed as part of a [Docker](https://docs.docker.com/reference/) deployment for simplicity.  Presently you can download the image from [Github Packages](https://github.com/tkottke90/ffmpeg-api/pkgs/container/ffmpeg-api).