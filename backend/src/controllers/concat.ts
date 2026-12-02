import { Controller, Next, Response, Request, Post } from '@decorators/express';
import express from 'express';
import { Inject } from '@decorators/di';
import { randomUUID } from 'crypto';
import { z } from 'zod';
import { resolve } from 'path';
import { API_PREFIX } from './api-prefix';
import { FfmpegService } from '../services/ffmpeg.service';
import { UploadAudioSegments } from '../middleware/multer.middleware';
import { BadRequestError } from '../utilities/errors.util';
import { FileSystemService } from '../services/fileSystem.service';
import { LoggerService } from '../services';

const FORMATS: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4'
};

const MAX_GAP_SECONDS = 30;
const MIN_BITRATE_K = 8;
const MAX_BITRATE_K = 320;
const LOSSLESS_FORMATS = ['wav', 'flac'];
// libvorbis refuses higher rates at the fixed 24 kHz mono output
const MAX_FORMAT_BITRATE_K: Record<string, number> = { ogg: 90 };

// Accepts `128`, `128k` or `128kbps` (case-insensitive); normalized to `128k`
const bitrateSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}(k|kbps)?$/i, 'bitrate must look like "128k"')
  .transform((v) => parseInt(v, 10))
  .refine((n) => n >= MIN_BITRATE_K && n <= MAX_BITRATE_K, {
    message: `bitrate must be between ${MIN_BITRATE_K}k and ${MAX_BITRATE_K}k`
  })
  .transform((n) => `${n}k`)
  .optional();

function parseBitrate(value: unknown, format: string) {
  // Empty field behaves like an omitted one
  const result = bitrateSchema.safeParse(value === '' ? undefined : value);
  if (!result.success) {
    throw new BadRequestError(result.error.issues[0].message);
  }

  // Lossless formats have no bitrate to set, so the field is ignored
  if (!result.data || LOSSLESS_FORMATS.includes(format)) return undefined;

  const max = MAX_FORMAT_BITRATE_K[format];
  if (max && parseInt(result.data, 10) > max) {
    throw new BadRequestError(
      `bitrate for ${format} output can be at most ${max}k`
    );
  }
  return result.data;
}

function parseGap(value: unknown) {
  if (value === undefined || value === '') return 0.7;
  const gap = Number(value);
  if (!Number.isFinite(gap) || gap < 0 || gap > MAX_GAP_SECONDS) {
    throw new BadRequestError(
      `gapSeconds must be a number between 0 and ${MAX_GAP_SECONDS}`
    );
  }
  return gap;
}

function parseBoolean(value: unknown, name: string) {
  if (value === undefined || value === '') return true;
  const v = String(value).toLowerCase();
  if (v === 'true') return true;
  if (v === 'false') return false;
  throw new BadRequestError(`${name} must be 'true' or 'false'`);
}

@Controller(`${API_PREFIX}/concat`)
export class ConcatController {
  constructor(
    @Inject('FfmpegService') private readonly ffmpeg: FfmpegService,
    @Inject('FileSystemService') private readonly fileSystem: FileSystemService
  ) {}

  // Multipart form: `audio` (repeated, ordered), optional `gapSeconds`
  // (default 0.7), `outputFormat` (default mp3), `normalize` (default true),
  // `bitrate` (e.g. `128k`; lossy formats only, default encoder bitrate)
  @Post('/', [UploadAudioSegments])
  async concat(
    @Request() req: express.Request,
    @Response() res: express.Response,
    @Next() next: express.NextFunction
  ) {
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    const cleanup = [...files.map((f) => f.path)];
    let output = '';

    const removeAll = async () => {
      await Promise.all(
        cleanup.map((path) =>
          this.fileSystem.removeFile(path).catch((err) => {
            // The output file doesn't exist if ffmpeg failed before writing it
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
            LoggerService.error(err as unknown as Error);
          })
        )
      );
    };

    try {
      if (files.length === 0) {
        throw new BadRequestError(
          'No audio segments provided. Send one or more files with the key audio'
        );
      }

      const gapSeconds = parseGap(req.body?.gapSeconds);
      const normalize = parseBoolean(req.body?.normalize, 'normalize');
      const format = String(req.body?.outputFormat || 'mp3').toLowerCase();

      if (!FORMATS[format]) {
        throw new BadRequestError(
          `Unsupported outputFormat '${format}'. Supported: ${Object.keys(
            FORMATS
          ).join(', ')}`
        );
      }

      const bitrate = parseBitrate(req.body?.bitrate, format);

      output = resolve('uploads', `${randomUUID()}.${format}`);
      cleanup.push(output);

      await this.ffmpeg.concat(
        files.map((f) => f.path),
        output,
        { gapSeconds, normalize, bitrate }
      );

      res.type(FORMATS[format]);
      res.sendFile(output, (err) => {
        if (err) next(err);
        void removeAll();
      });
    } catch (error) {
      await removeAll();
      next(error);
    }
  }
}
