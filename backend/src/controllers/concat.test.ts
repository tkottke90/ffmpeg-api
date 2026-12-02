import { expect } from 'chai';
import { execFileSync, spawnSync } from 'child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'fs';
import { Server } from 'http';
import { AddressInfo } from 'net';
import { tmpdir } from 'os';
import { join } from 'path';
import app from '../app';

function hasFfmpeg() {
  try {
    execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function probe(file: string) {
  const out = execFileSync(
    'ffprobe',
    [
      '-v',
      'error',
      '-show_entries',
      'stream=sample_rate,channels:format=duration',
      '-of',
      'json',
      file
    ],
    { encoding: 'utf8' }
  );
  const json = JSON.parse(out);
  return {
    sampleRate: Number(json.streams[0].sample_rate),
    channels: Number(json.streams[0].channels),
    duration: Number(json.format.duration)
  };
}

function probeBitrate(file: string) {
  return Number(
    execFileSync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=bit_rate',
        '-of',
        'csv=p=0',
        file
      ],
      { encoding: 'utf8' }
    )
  );
}

function meanVolume(file: string, from: number, to: number) {
  const r = spawnSync(
    'ffmpeg',
    [
      '-hide_banner',
      '-i',
      file,
      '-af',
      `atrim=${from}:${to},volumedetect`,
      '-f',
      'null',
      '-'
    ],
    { encoding: 'utf8' }
  );
  const match = /mean_volume: (-?[\d.]+) dB/.exec(r.stderr);
  if (!match) throw new Error(`volumedetect failed: ${r.stderr}`);
  return Number(match[1]);
}

describe('POST /api/v1/concat', function () {
  this.timeout(30000);

  let server: Server;
  let baseUrl: string;
  let workDir: string;
  let loud: string;
  let quiet: string;

  const uploadsBefore = () => {
    try {
      return readdirSync('uploads').length;
    } catch {
      return 0;
    }
  };

  const post = async (
    files: string[],
    fields: Record<string, string> = {},
    field = 'audio'
  ) => {
    const form = new FormData();
    files.forEach((f) =>
      form.append(field, new Blob([readFileSync(f)]), 'a.wav')
    );
    Object.entries(fields).forEach(([k, v]) => form.append(k, v));
    return fetch(`${baseUrl}/api/v1/concat`, { method: 'POST', body: form });
  };

  const save = async (res: Response, name: string) => {
    const path = join(workDir, name);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
    return path;
  };

  before(async function () {
    if (!hasFfmpeg()) this.skip();

    workDir = mkdtempSync(join(tmpdir(), 'concat-test-'));
    loud = join(workDir, 'loud.wav');
    quiet = join(workDir, 'quiet.wav');

    // 24kHz mono PCM, matching the TTS source: 1s loud tone, 2s quiet tone
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=f=440:d=1:sample_rate=24000',
      '-ac',
      '1',
      loud
    ]);
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'sine=f=220:d=2:sample_rate=24000,volume=0.05',
      '-ac',
      '1',
      quiet
    ]);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server?.close();
    if (workDir) rmSync(workDir, { recursive: true, force: true });
  });

  describe('validation', () => {
    it('returns 400 when no files are provided', async () => {
      const res = await post([]);
      expect(res.status).to.equal(400);
      expect((await res.json()).message).to.match(/No audio segments/);
    });

    it('returns 400 when files use the wrong field name', async () => {
      const res = await post([loud], {}, 'video');
      expect(res.status).to.equal(400);
    });

    for (const gap of ['abc', '-1', '31']) {
      it(`returns 400 for gapSeconds=${gap}`, async () => {
        const res = await post([loud], { gapSeconds: gap });
        expect(res.status).to.equal(400);
        const body = await res.json();
        expect(body.message).to.match(/^Validation Failed: 1 value failed/);
        expect(body.details).to.have.property('gapSeconds');
      });
    }

    it('returns 400 for an unsupported outputFormat', async () => {
      const res = await post([loud], { outputFormat: 'exe' });
      expect(res.status).to.equal(400);
      const body = await res.json();
      expect(body.message).to.match(/^Validation Failed: 1 value failed/);
      expect(body.details).to.have.property('outputFormat');
    });

    it('returns 400 for an invalid normalize value', async () => {
      const res = await post([loud], { normalize: 'maybe' });
      expect(res.status).to.equal(400);
      const body = await res.json();
      expect(body.message).to.match(/^Validation Failed: 1 value failed/);
      expect(body.details).to.have.property('normalize');
    });

    for (const bitrate of ['abc', '7k', '321k', '-5k', '12.5k']) {
      it(`returns 400 for bitrate=${bitrate}`, async () => {
        const res = await post([loud], { bitrate });
        expect(res.status).to.equal(400);
        const body = await res.json();
        expect(body.message).to.match(/^Validation Failed: 1 value failed/);
        expect(body.details).to.have.property('bitrate');
      });
    }

    it('returns 400 for an ogg bitrate the encoder cannot produce', async () => {
      const res = await post([loud], { outputFormat: 'ogg', bitrate: '128k' });
      expect(res.status).to.equal(400);
      expect((await res.json()).message).to.match(/ogg/);
    });

    it('returns 422 when a segment is not valid audio', async () => {
      const bad = join(workDir, 'bad.wav');
      writeFileSync(bad, 'not audio');
      const res = await post([loud, bad]);
      expect(res.status).to.equal(422);
    });
  });

  describe('concatenation', () => {
    it('joins segments with the default 0.7s gap into a 24kHz mono mp3', async () => {
      const res = await post([loud, quiet]);
      expect(res.status).to.equal(200);
      expect(res.headers.get('content-type')).to.equal('audio/mpeg');

      const info = probe(await save(res, 'default.mp3'));
      expect(info.sampleRate).to.equal(24000);
      expect(info.channels).to.equal(1);
      // 1 + 0.7 + 2, plus a little mp3 encoder padding
      expect(info.duration).to.be.closeTo(3.7, 0.15);
    });

    it('inserts no gap when gapSeconds=0', async () => {
      const res = await post([loud, quiet], {
        gapSeconds: '0',
        outputFormat: 'wav',
        normalize: 'false'
      });
      expect(res.status).to.equal(200);

      const info = probe(await save(res, 'nogap.wav'));
      expect(info.duration).to.be.closeTo(3.0, 0.05);
    });

    it('treats an empty gapSeconds like an omitted one (default 0.7s gap)', async () => {
      const res = await post([loud, quiet], {
        gapSeconds: '',
        outputFormat: 'wav',
        normalize: 'false'
      });
      expect(res.status).to.equal(200);

      const info = probe(await save(res, 'emptygap.wav'));
      // 1 + 0.7 + 2; a coerced '' -> 0 would give 3.0
      expect(info.duration).to.be.closeTo(3.7, 0.05);
    });

    it('accepts empty and mixed-case optional fields', async () => {
      for (const fields of [{ normalize: '' }, { normalize: 'FALSE' }]) {
        const res = await post([loud], { ...fields, outputFormat: 'wav' });
        expect(res.status).to.equal(200);
        await res.arrayBuffer();
      }
    });

    it('uses the configured gap', async () => {
      const res = await post([loud, quiet], {
        gapSeconds: '2',
        outputFormat: 'wav',
        normalize: 'false'
      });
      const info = probe(await save(res, 'gap2.wav'));
      expect(info.duration).to.be.closeTo(5.0, 0.05);
    });

    it('does not add a trailing gap after the last segment', async () => {
      const res = await post([loud], {
        gapSeconds: '2',
        outputFormat: 'wav',
        normalize: 'false'
      });
      const info = probe(await save(res, 'single.wav'));
      expect(info.duration).to.be.closeTo(1.0, 0.05);
    });

    it('preserves upload order', async () => {
      const ab = await post([loud, quiet], {
        gapSeconds: '0',
        outputFormat: 'wav',
        normalize: 'false'
      });
      const ba = await post([quiet, loud], {
        gapSeconds: '0',
        outputFormat: 'wav',
        normalize: 'false'
      });
      const abBytes = readFileSync(await save(ab, 'ab.wav'));
      const baBytes = readFileSync(await save(ba, 'ba.wav'));
      expect(abBytes.equals(baBytes)).to.equal(false);
    });

    it('honours the requested output format', async () => {
      const res = await post([loud], { outputFormat: 'flac' });
      expect(res.status).to.equal(200);
      expect(res.headers.get('content-type')).to.equal('audio/flac');
      expect(probe(await save(res, 'out.flac')).sampleRate).to.equal(24000);
    });

    it('encodes at the requested bitrate', async () => {
      const bitrateOf = async (fields: Record<string, string>, name: string) =>
        probeBitrate(await save(await post([loud, quiet], fields), name));

      const low = await bitrateOf({ bitrate: '32k' }, 'b32.mp3');
      const high = await bitrateOf({ bitrate: '128k' }, 'b128.mp3');
      expect(low).to.be.closeTo(32000, 6000);
      expect(high).to.be.closeTo(128000, 20000);
    });

    it('accepts bitrate without the k suffix and with kbps', async () => {
      for (const bitrate of ['64', '64kbps', '64K']) {
        const res = await post([loud], { bitrate });
        expect(res.status).to.equal(200);
        await res.arrayBuffer();
      }
    });

    it('ignores bitrate for lossless formats', async () => {
      const res = await post([loud], { outputFormat: 'wav', bitrate: '128k' });
      expect(res.status).to.equal(200);
      expect(probe(await save(res, 'lossless.wav')).sampleRate).to.equal(24000);
    });

    it('resamples non-24kHz stereo input to 24kHz mono', async () => {
      const stereo = join(workDir, 'stereo.wav');
      execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=f=300:d=1:sample_rate=44100',
        '-ac',
        '2',
        stereo
      ]);
      const res = await post([stereo, loud], { outputFormat: 'wav' });
      const info = probe(await save(res, 'mixed.wav'));
      expect(info.sampleRate).to.equal(24000);
      expect(info.channels).to.equal(1);
    });
  });

  describe('normalization', () => {
    it('raises a quiet input towards the target level when enabled', async () => {
      const opts = { outputFormat: 'wav' };
      const off = await save(
        await post([quiet], { ...opts, normalize: 'false' }),
        'norm-off.wav'
      );
      const on = await save(
        await post([quiet], { ...opts, normalize: 'true' }),
        'norm-on.wav'
      );

      expect(meanVolume(on, 0, 2)).to.be.greaterThan(
        meanVolume(off, 0, 2) + 10
      );
    });

    it('brings segments of different loudness to a consistent level', async () => {
      const opts = { gapSeconds: '0', outputFormat: 'wav' };
      const off = await save(
        await post([loud, quiet], { ...opts, normalize: 'false' }),
        'level-off.wav'
      );
      const on = await save(
        await post([loud, quiet], { ...opts, normalize: 'true' }),
        'level-on.wav'
      );

      // loud tone is 0-1s, quiet tone is 1-3s
      const spread = (f: string) =>
        Math.abs(meanVolume(f, 0.1, 0.9) - meanVolume(f, 1.1, 2.9));

      expect(spread(off)).to.be.greaterThan(20);
      expect(spread(on)).to.be.lessThan(3);
    });

    it('keeps the requested gap and 24kHz output when normalizing', async () => {
      const res = await post([loud, quiet], {
        gapSeconds: '1',
        outputFormat: 'wav'
      });
      const info = probe(await save(res, 'norm-gap.wav'));
      expect(info.sampleRate).to.equal(24000);
      expect(info.duration).to.be.closeTo(4.0, 0.1);
    });

    it('defaults to normalizing', async () => {
      const def = await save(
        await post([quiet], { outputFormat: 'wav' }),
        'norm-default.wav'
      );
      const off = await save(
        await post([quiet], { outputFormat: 'wav', normalize: 'false' }),
        'norm-off2.wav'
      );

      expect(meanVolume(def, 0, 2)).to.be.greaterThan(
        meanVolume(off, 0, 2) + 10
      );
    });
  });

  describe('statelessness', () => {
    it('leaves no files in uploads/ after success or failure', async () => {
      const before = uploadsBefore();

      await (await post([loud, quiet])).arrayBuffer();
      await (await post([loud], { gapSeconds: 'abc' })).arrayBuffer();
      const bad = join(workDir, 'bad2.wav');
      writeFileSync(bad, 'nope');
      await (await post([loud, bad])).arrayBuffer();

      // cleanup runs after the response is flushed
      await new Promise((r) => setTimeout(r, 300));
      expect(uploadsBefore()).to.equal(before);
    });
  });
});
